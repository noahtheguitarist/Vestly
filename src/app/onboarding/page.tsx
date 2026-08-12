"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LogIn,
  ShieldCheck,
  TrendingUp,
  MessageCircle,
  CheckCircle2,
  ArrowRight,
  Loader2,
  Sparkles,
  Info,
} from "lucide-react";
import { IntakeForm } from "@/components/finances/IntakeForm";
import { HelpTip } from "@/components/ui/HelpTip";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";
import { FINANCIAL_INTAKE, safeToInvest, emergencyFundStatus } from "@/lib/mock-data";
import { computeRiskCapacity, riskFactor, clampRisk, type RiskCapacity } from "@/lib/risk-scoring";
import { splitAllocation } from "@/lib/trading/allocation";
import { formatCurrency } from "@/lib/format";
import type { FinancialIntake } from "@/lib/types";
import type { LongTermPick } from "@/lib/screening/long-term";

const STEPS = ["Welcome", "Your finances", "Your plan", "Ready"] as const;

interface PlanResponse {
  picks: LongTermPick[];
  screened: number;
  considered: number;
  source: string;
  personalization: string[];
}

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [intake, setIntake] = useState<FinancialIntake>(FINANCIAL_INTAKE);

  // The user's finances propose a risk score; the slider lets them override it, and
  // the override is what drives every downstream number.
  const capacity = useMemo(() => computeRiskCapacity(intake), [intake]);
  const suggestedRisk = capacity.score;
  const [riskOverride, setRiskOverride] = useState<number | null>(null);
  const riskScore = riskOverride ?? suggestedRisk;

  const { amount: safeAmount, reasons, toEmergencyFund, splitNote } = safeToInvest(intake);
  const ef = emergencyFundStatus(intake);
  const monthlyLeftover = intake.monthlyIncome - intake.fixedMonthlyExpenses;

  const blocked = reasons.length > 0 || safeAmount <= 0;
  // The split applies to the money the user can actually invest this month — not to
  // an invented portfolio balance.
  const split = useMemo(() => splitAllocation(safeAmount, riskScore), [safeAmount, riskScore]);

  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [recsLoading, setRecsLoading] = useState(false);
  const [slowScreen, setSlowScreen] = useState(false);
  // Bumping this re-runs the screen without any answer having changed. A short
  // market feed is transient — the background rebuild is usually a minute or two
  // behind — so the fix is genuinely to ask again.
  const [retry, setRetry] = useState(0);

  // Screening the whole US market is rate-limited and slow from cold, so start it
  // the moment onboarding opens rather than when the answer is first needed.
  useEffect(() => {
    void fetch("/api/market/prewarm").catch(() => {});
  }, []);

  // Everything the screener needs about this person, in the shape the API wants.
  // Serialized as a string so the effect below re-runs when any of it changes —
  // a new object identity every render would loop forever.
  const profileKey = useMemo(
    () =>
      JSON.stringify({
        risk: riskScore,
        amount: split.longTerm,
        horizon: intake.timeHorizonYears,
        incomeStability: intake.incomeStability,
        cushionRatio: ef.target > 0 ? intake.currentSavings / ef.target : 1,
        highestDebtApr: intake.debts.reduce((m, d) => Math.max(m, d.apr), 0),
        existing: (intake.existingHoldings ?? []).map((h) => ({
          ticker: h.ticker,
          name: h.name,
          type: h.type,
          value: h.value,
        })),
      }),
    [riskScore, split.longTerm, intake, ef.target],
  );

  useEffect(() => {
    if (step !== 2 || blocked) return;
    let cancelled = false;
    setRecsLoading(true);
    setSlowScreen(false);
    // A cold market build is rate-limited and can run for minutes. Say so rather
    // than leaving an unexplained spinner on screen.
    const slowTimer = setTimeout(() => {
      if (!cancelled) setSlowScreen(true);
    }, 6000);

    fetch("/api/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: profileKey,
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setPlan(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setRecsLoading(false);
          setSlowScreen(false);
        }
      });
    return () => {
      cancelled = true;
      clearTimeout(slowTimer);
    };
  }, [step, blocked, profileKey, retry]);

  const finish = useCallback(() => {
    try {
      localStorage.setItem("ia-financial-intake", JSON.stringify(intake));
      localStorage.setItem(
        "ia-user-profile",
        JSON.stringify({
          name: "",
          email: "",
          riskScore,
          riskLabel: riskFactor(riskScore).label,
          onboardingComplete: true,
          notificationPrefs: { weeklyEmail: true, proactiveNudges: false, downturnCheckIns: true },
        }),
      );
      localStorage.setItem("ia-portfolio", JSON.stringify({ cash: 0, holdings: [] }));
      if (!blocked && plan?.picks?.length) {
        localStorage.setItem(
          "ia-plan",
          JSON.stringify({
            riskScore,
            horizonYears: intake.timeHorizonYears,
            monthlyLongTerm: split.longTerm,
            picks: plan.picks,
            // Carried through so the dashboard can show the same reasoning the
            // user agreed to here, rather than a bare list of tickers.
            personalization: plan.personalization ?? [],
            screened: plan.screened,
          }),
        );
        localStorage.setItem(
          "ia-daytrading",
          JSON.stringify({
            monthlyBudget: split.dayTrading,
            dayTradingPct: split.dayTradingPct,
            // The book sizes each trade off this. Omitting it left every user on
            // the default score of 6, so a very aggressive investor was quietly
            // capped at a third per trade instead of the half their profile calls
            // for — and the "Recommended for you" badge sat on the wrong option.
            riskScore,
          }),
        );
      } else {
        localStorage.removeItem("ia-plan");
        localStorage.removeItem("ia-daytrading");
      }
    } catch {
      // non-critical for a prototype
    }
    // Create the account before landing in the app.
    router.push("/signup");
  }, [intake, riskScore, blocked, plan, split, router]);

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      {/* Onboarding is the app's front door for signed-out visitors, so returning
          users need a way out of it that isn't "complete the questionnaire again". */}
      <div className="absolute right-4 top-4 flex items-center gap-2 text-xs sm:right-6 sm:top-6">
        <span className="hidden text-text-muted sm:inline">Already have an account?</span>
        <Link
          href="/signin"
          className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface-raised px-4 py-2 font-semibold text-text-primary hover:bg-surface"
        >
          <LogIn size={14} /> Sign in
        </Link>
      </div>

      <div className="mb-6 flex items-center justify-center gap-2.5">
        <VestlyMark size={34} />
        <VestlyWordmark className="text-xl" />
      </div>

      <div className="mb-8 flex items-center justify-center gap-1.5">
        {STEPS.map((s, i) => (
          <div
            key={s}
            className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? "bg-brand" : "bg-border-strong"}`}
          />
        ))}
      </div>

      {step === 0 && (
        <div className="space-y-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-white">
            <TrendingUp size={26} />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-text-primary">
              Welcome to Vestly — let&apos;s find out how much you can safely invest, and where
            </h1>
            <p className="mt-2 text-sm text-text-secondary">
              In about a minute, we&apos;ll turn your real numbers into a clear starting point. This
              isn&apos;t licensed financial advice — but we&apos;ll show you the full reasoning behind
              every number, every time.
            </p>
          </div>

          <div className="space-y-3 text-left">
            <HowItWorksRow
              icon={<ShieldCheck size={18} />}
              title="We check the basics first"
              body="Emergency fund and high-interest debt come before any investment recommendation — even if that means starting at $0."
            />
            <HowItWorksRow
              icon={<TrendingUp size={18} />}
              title="We screen the whole US market, for you specifically"
              body="Thousands of listed stocks, ETFs and bond funds are ranked against your own situation — not a template — and we show what about your answers produced each pick."
            />
            <HowItWorksRow
              icon={<MessageCircle size={18} />}
              title="Nothing is pre-filled"
              body="We start every number at zero, and we never invent a goal or a holding you didn't tell us about."
            />
          </div>

          <button
            onClick={() => setStep(1)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Start with Vestly <ArrowRight size={16} />
          </button>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-text-primary">A few numbers about your finances</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Everything starts blank on purpose — fill in what applies to you, and you can always
              update it later in Finances.
            </p>
          </div>
          <IntakeForm
            value={intake}
            submitLabel="See my plan"
            onSubmit={(next) => {
              setIntake(next);
              setRiskOverride(null); // a new questionnaire re-proposes the score
              setStep(2);
            }}
          />
          <button onClick={() => setStep(0)} className="text-xs text-text-muted hover:text-text-primary">
            ← Back
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div className="text-center">
            <h1 className="text-xl font-semibold text-text-primary">Here&apos;s your starting point</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Built from what you told us. Move the risk slider and everything below updates.
            </p>
          </div>

          <div className="rounded-2xl border border-accent-amber/30 bg-accent-amber-soft/50 p-6 text-center">
            <p className="text-xs font-medium uppercase tracking-wide text-accent-amber">
              Safe to invest each month
            </p>
            <p className="stat-num mt-1 text-4xl font-medium text-text-primary">{formatCurrency(safeAmount)}</p>
            {reasons.length > 0 ? (
              <ul className="mx-auto mt-2 max-w-md space-y-1 text-xs text-text-secondary">
                {reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : safeAmount <= 0 && toEmergencyFund <= 0 ? (
              <p className="mt-1 text-xs text-text-secondary">
                Add your income and expenses above and we&apos;ll work out what&apos;s genuinely spare.
              </p>
            ) : splitNote ? (
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-text-secondary">
                {splitNote}
              </p>
            ) : (
              <p className="mt-1 text-xs text-text-secondary">
                After your fixed expenses and a fully-funded emergency cushion, with a margin left
                spare rather than committing every last dollar.
              </p>
            )}

            {/* The two destinations, side by side, when the cushion isn't finished */}
            {toEmergencyFund > 0 && (
              <div className="mx-auto mt-3 grid max-w-md grid-cols-2 gap-2">
                <div className="rounded-xl border border-border-strong bg-surface p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-text-muted">
                    To your cushion
                  </p>
                  <p className="stat-num text-lg font-medium text-text-primary">
                    {formatCurrency(toEmergencyFund)}
                  </p>
                </div>
                <div className="rounded-xl border border-brand/25 bg-brand/5 p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-brand">
                    To investing
                  </p>
                  <p className="stat-num text-lg font-medium text-text-primary">
                    {formatCurrency(safeAmount)}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Risk profile — interactive, and it drives the holdings below */}
          <RiskCard
            score={riskScore}
            suggested={suggestedRisk}
            capacity={capacity}
            onChange={(v) => setRiskOverride(v)}
          />

          {/* Emergency fund — capped at 100% */}
          <EmergencyFundCard status={ef} months={intake.emergencyFundTargetMonths} />

          {monthlyLeftover > 0 && (
            <p className="text-center text-xs text-text-muted">
              You have {formatCurrency(monthlyLeftover)} left over each month after your fixed
              expenses.
            </p>
          )}

          {!blocked && (
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-brand/25 bg-brand/5 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-brand">
                    Long-term investing
                  </p>
                  <p className="stat-num mt-1 text-2xl font-medium text-text-primary">
                    {formatCurrency(split.longTerm)}
                  </p>
                  <p className="text-xs text-text-muted">{split.longTermPct}% · steady &amp; diversified</p>
                </div>
                <div className="rounded-2xl border border-accent-amber/30 bg-accent-amber-soft/40 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-accent-amber">
                    Automated day trading
                  </p>
                  <p className="stat-num mt-1 text-2xl font-medium text-text-primary">
                    {formatCurrency(split.dayTrading)}
                  </p>
                  <p className="text-xs text-text-muted">{split.dayTradingPct}% · active, higher risk</p>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-text-muted">{split.rationale}</p>
            </div>
          )}

          {blocked ? (
            <div className="rounded-2xl border border-status-warning/30 bg-status-warning/5 p-4">
              <p className="text-sm font-semibold text-text-primary">First things first</p>
              <p className="mt-1 text-xs text-text-secondary">
                We&apos;re not going to recommend investments yet — building your emergency fund and
                clearing high-interest debt comes first. Once that&apos;s handled, we&apos;ll suggest a
                specific portfolio tailored to you.
              </p>
            </div>
          ) : (
            <PlanCard
              plan={plan}
              loading={recsLoading}
              slow={slowScreen}
              longTerm={split.longTerm}
              horizonYears={intake.timeHorizonYears}
              onRetry={() => setRetry((n) => n + 1)}
            />
          )}

          <div className="flex gap-2">
            <button
              onClick={() => setStep(1)}
              className="flex-1 rounded-full border border-border-strong py-2.5 text-sm font-medium text-text-secondary hover:bg-surface"
            >
              Back
            </button>
            <button
              onClick={() => setStep(3)}
              className="flex-1 rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              This looks right
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6 text-center">
          <CheckCircle2 size={48} className="mx-auto text-status-good" />
          <div>
            <h1 className="text-2xl font-semibold text-text-primary">Your plan is ready</h1>
            <p className="mt-2 text-sm text-text-secondary">
              Next we&apos;ll create your account so this plan is saved and you can pick up where you
              left off. Nothing here is locked in — you can change your risk, your finances, or your
              holdings at any time.
            </p>
          </div>
          <button
            onClick={finish}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Create my account <ArrowRight size={16} />
          </button>
          <button
            onClick={() => setStep(2)}
            className="text-xs text-text-muted hover:text-text-primary"
          >
            ← Back to my plan
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function RiskCard({
  score,
  suggested,
  capacity,
  onChange,
}: {
  score: number;
  suggested: number;
  capacity: RiskCapacity;
  onChange: (v: number) => void;
}) {
  const factor = riskFactor(score);
  const [lo, hi] = factor.confidencePct;
  return (
    <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Risk profile</p>
        <p className="text-xs text-text-muted">
          {score} / 10
          {score !== suggested && (
            <button
              onClick={() => onChange(suggested)}
              className="ml-2 text-brand hover:underline"
              type="button"
            >
              reset to {suggested}
            </button>
          )}
        </p>
      </div>
      <p className="mt-0.5 text-lg font-semibold text-brand">{factor.label}</p>

      <input
        type="range"
        min={1}
        max={10}
        step={1}
        value={score}
        onChange={(e) => onChange(clampRisk(Number(e.target.value)))}
        aria-label="Risk factor"
        className="mt-3 h-2 w-full cursor-pointer appearance-none rounded-full bg-gradient-to-r from-status-good via-accent-amber to-status-critical [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-brand [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow"
      />
      <div className="mt-1 flex justify-between text-[10px] text-text-muted">
        <span>1 · Safest</span>
        <span>10 · Most aggressive</span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Stat
          label="Targets"
          value={`${factor.targetReturnPct}%/yr`}
          help="The average yearly return this mix aims for over the long run — not a promise, and not what any single year will look like."
        />
        <Stat
          label="Confidence"
          value={lo === hi ? `${lo}%` : `${lo}-${hi}%`}
          help="Roughly how often a mix like this has landed near its target over long holding periods. The rest of the time it came in above or below."
        />
        <Stat
          label="Typical drop"
          value={`−${factor.typicalDrawdownPct}%`}
          help={`How far this mix would be expected to fall from its high point during a normal bad stretch — so a $1,000 balance could sit near ${formatCurrency(1000 * (1 - factor.typicalDrawdownPct / 100))} for a while. It's the part most people underestimate: drops like this are normal and usually recover, and the plan only works if you can leave the money alone through one.`}
        />
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">{factor.blurb}</p>
      <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
        <span className="font-medium text-text-secondary">Typical drop</span> is the one worth
        pausing on: at this setting your balance could fall about{" "}
        <span className="font-medium text-text-secondary">{factor.typicalDrawdownPct}%</span> below
        its peak in a bad stretch and stay there for months. That&apos;s expected behavior, not a
        failure — but pick a level you could actually sit through without selling.
      </p>

      {/* The score is read off the user's finances rather than asked for, so it has to
          show its working — otherwise the number is just an assertion, and the user
          can't tell which of their answers they'd have to change to move it. Wider
          bars are the parts carrying the score. */}
      <div className="mt-3 rounded-xl border border-border-strong bg-surface p-3">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          How we got {suggested} / 10
        </p>
        <ul className="space-y-1">
          {capacity.factors
            .filter((f) => f.kind === "capacity")
            .map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-[11px] text-text-secondary">
                <span className="w-32 shrink-0">
                  {f.label}
                  <span className="ml-1 text-text-muted">{Math.round(f.weight * 100)}%</span>
                </span>
                <span className="h-1 flex-1 rounded-full bg-border-strong">
                  <span
                    className="block h-full rounded-full bg-brand"
                    style={{ width: `${Math.round(f.value * 100)}%` }}
                  />
                </span>
                <span className="w-32 shrink-0 text-right text-text-muted">{f.detail}</span>
              </li>
            ))}
        </ul>

        {/* Drags are drawn as what they take away, never as what they award. A filled
            bar here is a problem, and no debt leaves it empty — the opposite of the
            capacity bars above, which is the distinction the score itself turns on. */}
        <p className="mb-1.5 mt-3 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          Counting against it
        </p>
        <ul className="space-y-1">
          {capacity.factors
            .filter((f) => f.kind === "drag")
            .map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-[11px] text-text-secondary">
                <span className="w-32 shrink-0">
                  {f.label}
                  <span className="ml-1 text-text-muted">up to −{Math.round(f.weight * 100)}%</span>
                </span>
                <span className="h-1 flex-1 rounded-full bg-border-strong">
                  <span
                    className="block h-full rounded-full bg-status-critical"
                    style={{ width: `${Math.round((1 - f.value) * 100)}%` }}
                  />
                </span>
                <span className="w-32 shrink-0 text-right text-text-muted">
                  {f.value === 1 ? `${f.detail} · nothing lost` : f.detail}
                </span>
              </li>
            ))}
        </ul>

        <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
          The top six are what you have to invest with, and they split the score between
          them. The two below only ever subtract — being debt-free and secure at work
          doesn&apos;t buy you a riskier mix, it just costs you nothing.{" "}
          <span className="text-text-secondary">{capacity.strongest.label.toLowerCase()}</span> is
          doing the most to lift your score, and{" "}
          <span className="text-text-secondary">{capacity.weakest.label.toLowerCase()}</span> the
          most to hold it down.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, help }: { label: string; value: string; help?: string }) {
  return (
    <div className="rounded-lg border border-border-strong bg-surface p-2" title={help}>
      <p className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-text-muted">
        {label}
        {help && <HelpTip title={label}>{help}</HelpTip>}
      </p>
      <p className="stat-num text-sm font-semibold text-text-primary">{value}</p>
    </div>
  );
}

function EmergencyFundCard({
  status,
  months,
}: {
  status: ReturnType<typeof emergencyFundStatus>;
  months: number;
}) {
  if (!status.sized) {
    return (
      <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Emergency fund</p>
        <p className="mt-1 text-sm text-text-secondary">
          Enter your fixed monthly expenses and we&apos;ll size a {months}-month cushion before
          recommending anything.
        </p>
      </div>
    );
  }
  const full = status.pct >= 1;
  return (
    <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          Emergency fund · {months} months
        </p>
        <p className={`text-sm font-semibold ${full ? "text-status-good" : "text-status-warning"}`}>
          {Math.round(status.pct * 100)}% funded
        </p>
      </div>
      <p className="mt-1 text-xs text-text-muted">
        {formatCurrency(status.funded)} of {formatCurrency(status.target)}
        {status.surplus > 0 && (
          <span className="text-status-good">
            {" "}
            · {formatCurrency(status.surplus)} above target, free to invest
          </span>
        )}
      </p>
      <div className="mt-2 h-1.5 rounded-full bg-border-strong">
        <div
          className={`h-full rounded-full ${full ? "bg-status-good" : "bg-status-warning"}`}
          style={{ width: `${status.pct * 100}%` }}
        />
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  loading,
  slow,
  longTerm,
  horizonYears,
  onRetry,
}: {
  plan: PlanResponse | null;
  loading: boolean;
  slow: boolean;
  longTerm: number;
  horizonYears: number;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
      <div className="mb-1 flex items-center gap-2">
        <Sparkles size={15} className="text-accent-amber" />
        <p className="text-sm font-semibold text-text-primary">
          Your long-term portfolio · {formatCurrency(longTerm)}/mo
        </p>
      </div>
      <p className="mb-3 text-[11px] text-text-muted">
        {plan
          ? `Screened ${plan.screened.toLocaleString()} US-listed stocks, ETFs and bond funds${
              plan.considered ? `, ranked the ${plan.considered.toLocaleString()} that qualified` : ""
            } for a ${horizonYears}-year horizon.`
          : "Screening the US market…"}
      </p>

      {loading ? (
        <div className="py-4">
          <div className="flex items-center gap-2 text-sm text-text-muted">
            <Loader2 size={15} className="animate-spin" /> Analyzing the market for you…
          </div>
          {slow && (
            <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
              This first screen pulls a full day of data for every US-listed security, and the
              market data feed limits how fast we can request it — so it can take a couple of
              minutes the very first time. Later screens are near-instant.
            </p>
          )}
        </div>
      ) : !plan?.picks?.length ? (
        // Two very different situations shared one message, and the wrong half of it
        // ran whenever the market feed came back short: a screen that found nothing
        // told the user to enter the monthly amount they had already entered, right
        // above a line claiming 12,415 securities had been screened for them.
        <div className="py-3">
          <p className="text-xs leading-relaxed text-text-muted">
            {longTerm <= 0
              ? "No recommendation yet — add a monthly amount above and we'll build one."
              : "We couldn't put a portfolio together from live market data just now — the market feed came back short. Nothing you entered is lost."}
          </p>
          {longTerm > 0 && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 rounded-full border border-border-strong px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:text-text-primary"
            >
              Try again
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {plan.picks.map((p) => (
            <div key={p.ticker}>
              <div className="flex items-center gap-3">
                <span className="w-14 shrink-0 text-sm font-semibold text-text-primary">{p.ticker}</span>
                <span className="min-w-0 flex-1">
                  <span className="mb-0.5 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-text-secondary">{p.name}</span>
                    <span className="shrink-0 text-xs text-text-muted tabular-nums">
                      <span className="font-semibold text-brand">{p.allocationPct}%</span>
                      {" · "}
                      {formatCurrency(p.dollarAmount)}
                    </span>
                  </span>
                  <span className="block h-1.5 rounded-full bg-border-strong">
                    <span
                      className="block h-full rounded-full bg-brand"
                      style={{ width: `${p.allocationPct}%` }}
                    />
                  </span>
                </span>
              </div>
              <p className="mt-1 pl-[4.25rem] text-[11px] leading-relaxed text-text-muted">{p.why}</p>
            </div>
          ))}
        </div>
      )}

      {/* What about THIS person produced this list. Without it, a screened
          portfolio is indistinguishable from a canned one. */}
      {!loading && plan?.personalization?.length ? (
        <div className="mt-3 rounded-xl border border-brand/20 bg-brand/5 p-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-brand">
            Why these, for you
          </p>
          <ul className="space-y-1">
            {plan.personalization.map((line) => (
              <li key={line} className="text-[11px] leading-relaxed text-text-secondary">
                • {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="mt-3 flex items-start gap-1.5 text-[11px] text-text-muted">
        <Info size={12} className="mt-0.5 shrink-0" />
        <span>
          Ordered largest position first. This is an educational prototype using paper money — not
          licensed financial advice.
        </span>
      </p>
    </div>
  );
}

function HowItWorksRow({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-3 rounded-xl border border-border-strong bg-surface-raised p-3.5">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
        {icon}
      </div>
      <div>
        <p className="text-sm font-medium text-text-primary">{title}</p>
        <p className="text-xs text-text-secondary">{body}</p>
      </div>
    </div>
  );
}
