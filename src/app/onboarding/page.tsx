"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, TrendingUp, MessageCircle, CheckCircle2, ArrowRight, Loader2, Sparkles } from "lucide-react";
import { IntakeForm } from "@/components/finances/IntakeForm";
import {
  FINANCIAL_INTAKE,
  USER_PROFILE,
  riskLabelForScore,
  safeToInvest,
  emergencyFundTarget,
} from "@/lib/mock-data";
import { computeRiskScore } from "@/lib/risk-scoring";
import { splitAllocation } from "@/lib/trading/allocation";
import { recommendStrategy, strategyById } from "@/lib/trading/strategies";
import { formatCurrency } from "@/lib/format";
import type { FinancialIntake, SecurityType } from "@/lib/types";

interface RecPick {
  ticker: string;
  name: string;
  assetClass: string;
  allocationPct: number;
  price: number;
  live: boolean;
  shares: number;
  dollarAmount: number;
  why: string;
}

function pickType(assetClass: string): SecurityType {
  if (assetClass === "Bonds") return "bond";
  if (assetClass === "Individual") return "stock";
  return "fund";
}

const STEPS = ["Welcome", "Your finances", "Your plan", "Ready"] as const;

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [intake, setIntake] = useState<FinancialIntake>(FINANCIAL_INTAKE);
  const riskScore = computeRiskScore(intake);
  const { amount: safeAmount, reasons } = safeToInvest(intake);

  const efTarget = emergencyFundTarget(intake);
  const efProgress = efTarget > 0 ? Math.min(1, intake.currentSavings / efTarget) : 1;
  const monthlyLeftover =
    intake.monthlyIncome - intake.fixedMonthlyExpenses - intake.monthlyAlreadyInvested;

  // The lump the recommendation allocates: money the user already has to invest, or an
  // illustrative starter. Recommendations are only shown when they're actually ready to invest.
  const pool = Math.max(intake.existingInvestmentsValue || 0, 10000);
  const blocked = reasons.length > 0;
  const split = splitAllocation(pool, riskScore);
  const dtStrategy = recommendStrategy(intake.monthlyIncome);
  const [recs, setRecs] = useState<RecPick[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);

  useEffect(() => {
    // Only fetch when viewing the plan step and the user is ready to invest.
    // Don't clear recs when leaving step 2 — finish() still needs them.
    if (step !== 2 || blocked) return;
    let cancelled = false;
    setRecsLoading(true);
    fetch(`/api/recommend?risk=${riskScore}&amount=${split.longTerm}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setRecs(d.picks ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRecsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [step, blocked, riskScore, pool]);

  function finish() {
    try {
      localStorage.setItem("ia-financial-intake", JSON.stringify(intake));
      localStorage.setItem(
        "ia-user-profile",
        JSON.stringify({
          ...USER_PROFILE,
          riskScore,
          riskLabel: riskLabelForScore(riskScore),
          onboardingComplete: true,
        }),
      );
      // Start the portfolio EMPTY — nothing is "yours" until you fund it and invest.
      localStorage.setItem("ia-portfolio", JSON.stringify({ cash: 0, holdings: [] }));
      // Save the recommendation as a target plan (percentages) the dashboard can act on later.
      if (!blocked && recs.length > 0) {
        localStorage.setItem(
          "ia-plan",
          JSON.stringify({
            riskScore,
            picks: recs.map((p) => ({
              ticker: p.ticker,
              name: p.name,
              type: pickType(p.assetClass),
              allocationPct: p.allocationPct,
              price: p.price,
              why: p.why,
            })),
          }),
        );
        localStorage.setItem(
          "ia-daytrading",
          JSON.stringify({ capital: split.dayTrading, strategyId: dtStrategy.id }),
        );
      } else {
        localStorage.removeItem("ia-plan");
        localStorage.removeItem("ia-daytrading");
      }
    } catch {
      // non-critical for a prototype
    }
    // Day trading is the main page.
    router.push("/trade");
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      {/* Brand */}
      <div className="mb-6 flex items-center justify-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white">
          V
        </div>
        <span className="text-lg font-semibold tracking-tight text-text-primary">Vestly</span>
      </div>

      {/* Progress */}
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
              title="Every recommendation includes the why"
              body="Historical performance, what could go up, what could go down, and how it fits your goals — never a bare ticker."
            />
            <HowItWorksRow
              icon={<MessageCircle size={18} />}
              title="We normalize volatility, honestly"
              body="Markets move. We'll help you tell a paper loss from a realized one, and we'll never talk you out of a genuinely prudent decision."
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
              This is a structured form, not an interview — answer what you can, and you can always
              update it later in Finances.
            </p>
          </div>
          <IntakeForm value={intake} submitLabel="See my plan" onSubmit={(next) => { setIntake(next); setStep(2); }} />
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
              Based on what you told us — we default to the lowest risk consistent with your situation.
            </p>
          </div>

          {/* Safe to invest — the headline number */}
          <div className="rounded-2xl border border-accent-amber/30 bg-accent-amber-soft/50 p-6 text-center">
            <p className="text-xs font-medium uppercase tracking-wide text-accent-amber">
              Safe to invest right now
            </p>
            <p className="stat-num mt-1 text-4xl font-medium text-text-primary">{formatCurrency(safeAmount)}</p>
            {reasons.length > 0 ? (
              <ul className="mx-auto mt-2 max-w-md space-y-1 text-xs text-text-secondary">
                {reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-text-secondary">
                After your expenses, your emergency fund, and any contributions you&apos;ve already
                committed to.
              </p>
            )}
          </div>

          {/* Supporting stats */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border-strong bg-surface-raised p-4 text-center">
              <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Risk profile</p>
              <p className="mt-1 text-lg font-semibold text-brand">{riskLabelForScore(riskScore)}</p>
              <p className="text-xs text-text-muted">{riskScore} / 10</p>
              <div className="mt-2 h-1.5 rounded-full bg-border-strong">
                <div className="h-full rounded-full bg-brand" style={{ width: `${(riskScore / 10) * 100}%` }} />
              </div>
            </div>
            <div className="rounded-xl border border-border-strong bg-surface-raised p-4 text-center">
              <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Emergency fund</p>
              <p className={`mt-1 text-lg font-semibold ${efProgress >= 1 ? "text-status-good" : "text-status-warning"}`}>
                {Math.round(efProgress * 100)}% funded
              </p>
              <p className="text-xs text-text-muted">{formatCurrency(intake.currentSavings)} of {formatCurrency(efTarget)}</p>
              <div className="mt-2 h-1.5 rounded-full bg-border-strong">
                <div
                  className={`h-full rounded-full ${efProgress >= 1 ? "bg-status-good" : "bg-status-warning"}`}
                  style={{ width: `${efProgress * 100}%` }}
                />
              </div>
            </div>
          </div>

          <p className="text-center text-xs text-text-muted">
            You have {formatCurrency(Math.max(0, monthlyLeftover))} left over each month after fixed
            expenses and current contributions.
          </p>

          {/* Day-trading vs long-term split */}
          {!blocked && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-brand/25 bg-brand/5 p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-brand">Long-term investing</p>
                <p className="stat-num mt-1 text-2xl font-medium text-text-primary">{formatCurrency(split.longTerm)}</p>
                <p className="text-xs text-text-muted">{100 - split.dayTradingPct}% · steady &amp; diversified</p>
              </div>
              <div className="rounded-2xl border border-accent-amber/30 bg-accent-amber-soft/40 p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-accent-amber">Automated day trading</p>
                <p className="stat-num mt-1 text-2xl font-medium text-text-primary">{formatCurrency(split.dayTrading)}</p>
                <p className="text-xs text-text-muted">
                  {split.dayTradingPct}% · {strategyById(dtStrategy.id).name}
                </p>
              </div>
            </div>
          )}

          {/* Recommended starting portfolio */}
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
            <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
              <div className="mb-2 flex items-center gap-2">
                <Sparkles size={15} className="text-accent-amber" />
                <p className="text-sm font-semibold text-text-primary">
                  Your long-term stocks · {formatCurrency(split.longTerm)}
                </p>
              </div>
              {recsLoading ? (
                <div className="flex items-center gap-2 py-4 text-sm text-text-muted">
                  <Loader2 size={15} className="animate-spin" /> Building your recommendation…
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recs.map((p) => (
                    <div key={p.ticker} className="flex items-center gap-3">
                      <span className="w-14 shrink-0 text-sm font-semibold text-text-primary">{p.ticker}</span>
                      <span className="min-w-0 flex-1">
                        <span className="mb-0.5 flex items-center justify-between gap-2">
                          <span className="truncate text-xs text-text-secondary">{p.name}</span>
                          <span className="shrink-0 text-sm font-semibold text-brand tabular-nums">{p.allocationPct}%</span>
                        </span>
                        <span className="block h-1.5 rounded-full bg-border-strong">
                          <span className="block h-full rounded-full bg-brand" style={{ width: `${p.allocationPct}%` }} />
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-3 text-[11px] text-text-muted">
                A target mix for your {riskLabelForScore(riskScore).toLowerCase()} profile — shown as
                percentages because you haven&apos;t invested anything yet. When you&apos;re ready,
                you&apos;ll choose an amount and we&apos;ll apply this split (paper — no real money).
              </p>
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={() => setStep(1)} className="flex-1 rounded-full border border-border-strong py-2.5 text-sm font-medium text-text-secondary hover:bg-surface">
              Back
            </button>
            <button onClick={() => setStep(3)} className="flex-1 rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
              This looks right
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6 text-center">
          <CheckCircle2 size={48} className="mx-auto text-status-good" />
          <div>
            <h1 className="text-2xl font-semibold text-text-primary">You&apos;re all set</h1>
            <p className="mt-2 text-sm text-text-secondary">
              Your dashboard is ready. You can adjust your risk score, update your finances, or ask
              the assistant anything at any time — nothing here is locked in.
            </p>
          </div>
          <button
            onClick={finish}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Start investing <ArrowRight size={16} />
          </button>
        </div>
      )}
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
