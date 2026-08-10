"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight, TrendingUp, Bot, Wallet } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { PortfolioPie } from "@/components/charts/PortfolioPie";
import { RiskSlider } from "@/components/charts/RiskSlider";
import { DashboardNews } from "@/components/news/DashboardNews";
import { safeToInvest } from "@/lib/mock-data";
import { useIntake } from "@/lib/intake-store";
import { useProfile } from "@/lib/profile-store";
import { usePortfolio, topHoldingsFrom, priceFor, type PlanPick } from "@/lib/portfolio-store";
import { useDayTradingBook, maxPositionValue, realizedThisMonth } from "@/lib/trading/book";
import { buildSummary, SCOPE_LABELS, type Scope } from "@/lib/portfolio-summary";
import { splitAllocation } from "@/lib/trading/allocation";
import { loadHistory, recordValue, PERIOD_LABELS, type Period, type ValuePoint } from "@/lib/value-history";
import { formatCurrency } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { riskFactor } from "@/lib/risk-scoring";

const PERIODS: Period[] = ["1D", "1W", "1M", "1Y", "ALL"];
const SCOPES: Scope[] = ["overall", "daytrading", "longterm"];

/** The plan onboarding saved, as it sits in localStorage. */
interface StoredPlan {
  picks: PlanPick[];
  monthlyLongTerm?: number;
  personalization?: string[];
  screened?: number;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <Dashboard />
    </Suspense>
  );
}

function Dashboard() {
  useAnnouncePage("Dashboard");
  const searchParams = useSearchParams();
  const [mounted, setMounted] = useState(false);
  // The top bar's Invest button deep-links straight into the long-term view.
  const [scope, setScope] = useState<Scope>(
    searchParams.get("view") === "longterm" ? "longterm" : "overall",
  );

  const { data: portfolio, loaded: portfolioLoaded, investPlan, deposit } = usePortfolio();
  const { book, loaded: bookLoaded } = useDayTradingBook();
  const { profile, update: updateProfile } = useProfile();
  const { intake } = useIntake();

  const [history, setHistory] = useState<ValuePoint[]>([]);

  const summary = useMemo(
    () => buildSummary({ scope, portfolio, book, history }),
    [scope, portfolio, book, history],
  );
  const overall = useMemo(
    () => buildSummary({ scope: "overall", portfolio, book, history }),
    [portfolio, book, history],
  );

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const longTerm = useMemo(
    () => buildSummary({ scope: "longterm", portfolio, book, history }),
    [portfolio, book, history],
  );

  // Snapshot today's gain so shorter periods have real data to measure against.
  //
  // Gated on BOTH stores having hydrated. Both read localStorage in an effect, so
  // the first render after mount sees an empty portfolio and a zero book — and
  // recording then wrote a snapshot missing everything the user owns, which the next
  // day's comparison read as a large overnight loss. The snapshot has to wait for
  // the real numbers.
  useEffect(() => {
    if (!mounted || !portfolioLoaded || !bookLoaded) return;
    setHistory(recordValue(overall.total, overall.gain, longTerm.gain));
    // Deliberately keyed on the rounded figures: re-record only when they move.
  }, [
    mounted,
    portfolioLoaded,
    bookLoaded,
    Math.round(overall.total),
    Math.round(overall.gain),
    Math.round(longTerm.gain),
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  const { amount: safeAmount, reasons, toEmergencyFund, splitNote } = safeToInvest(intake);
  const split = useMemo(
    () => splitAllocation(safeAmount, profile.riskScore),
    [safeAmount, profile.riskScore],
  );

  const holdings = topHoldingsFrom(portfolio, 5);
  // "Nothing invested yet" is about the long-term portfolio only. Onboarding always
  // writes a day-trading budget, so including `book.monthlyBudget` here meant the
  // get-started card — the one carrying the recommended plan — never appeared for
  // anyone who had just finished onboarding.
  const empty = portfolio.holdings.length === 0 && portfolio.cash === 0;

  const [plan, setPlan] = useState<StoredPlan | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("ia-plan");
      if (raw) setPlan(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Scope switcher — same layout, three different sets of numbers */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-text-muted">
            {scope === "overall"
              ? "Total portfolio value"
              : scope === "daytrading"
                ? "Day-trading account"
                : "Long-term portfolio"}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <h1 className="stat-num text-4xl font-medium tracking-tight text-text-primary md:text-5xl">
              {formatCurrency(summary.total, { maxFractionDigits: 2 })}
            </h1>
            {/* The same figure as the All time card, not a second opinion on it:
                both are the exact gain over what the money cost. */}
            {mounted && summary.principal > 0 && (
              <ChangeBadge dollarChange={summary.gain} pctChange={summary.returns.ALL.pct} />
            )}
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Dashboard scope"
          className="flex items-center rounded-full border border-border-strong bg-surface p-0.5 text-xs font-semibold"
        >
          {SCOPES.map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={scope === s}
              onClick={() => setScope(s)}
              className={`rounded-full px-3.5 py-2 transition-colors sm:px-4 ${
                scope === s
                  ? "bg-brand text-white"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {SCOPE_LABELS[s]}
            </button>
          ))}
        </div>
      </div>

      {empty && (
        <GetStarted
          plan={plan}
          // The figure Vestly actually recommended for the long-term sleeve. The
          // saved plan is authoritative because it's the number the user agreed to
          // in onboarding; the live split is the fallback if their finances have
          // changed since.
          defaultAmount={plan?.monthlyLongTerm ?? split.longTerm}
          onInvest={investPlan}
          onDeposit={deposit}
        />
      )}

      {/* Money made, per period */}
      <Card>
        <CardHeader
          title="Money made"
          subtitle={
            scope === "daytrading"
              ? "Realized profit and loss from closed trades."
              : "What your investments are worth against what you paid for them. Money you pay in isn't a gain, so a deposit never moves these."
          }
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {PERIODS.map((p) => {
            const r = summary.returns[p];
            const flat = Math.abs(r.dollar) < 0.005;
            const up = r.dollar >= 0;
            return (
              <div key={p} className="rounded-xl border border-border-strong bg-surface p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-text-muted">
                  {PERIOD_LABELS[p]}
                </p>
                {!mounted || !r.available ? (
                  <>
                    <p className="stat-num mt-1 text-lg font-medium text-text-muted">—</p>
                    <p className="text-[11px] text-text-muted">not enough history yet</p>
                  </>
                ) : (
                  <>
                    {/* Flat is its own state. A portfolio bought this morning has
                        made exactly nothing, and printing that in loss red with a
                        ▼ is how "I just started" becomes "I'm down". */}
                    <p
                      className={`stat-num mt-1 text-lg font-medium ${
                        flat
                          ? "text-text-primary"
                          : up
                            ? "text-status-good"
                            : "text-status-critical"
                      }`}
                    >
                      {flat ? "" : up ? "+" : "−"}
                      {formatCurrency(Math.abs(r.dollar))}
                    </p>
                    <p
                      className={`text-[11px] font-medium tabular-nums ${
                        flat
                          ? "text-text-muted"
                          : up
                            ? "text-status-good"
                            : "text-status-critical"
                      }`}
                    >
                      {flat ? "" : up ? "▲ " : "▼ "}
                      {Math.abs(r.pct).toFixed(2)}%
                    </p>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-1 border-accent-amber/30 bg-accent-amber-soft/50">
          <p className="text-xs font-medium uppercase tracking-wide text-accent-amber">
            Safe to invest this month
          </p>
          <p className="stat-num mt-1 text-3xl font-medium text-text-primary">
            {formatCurrency(safeAmount)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">
            {reasons.length > 0
              ? reasons[0]
              : splitNote
                ? splitNote
                : safeAmount > 0
                  ? "After your bills and a fully-funded emergency cushion, this is what's actually free."
                  : "Add your income and expenses in Finances and we'll work this out."}
          </p>
          {toEmergencyFund > 0 && (
            <p className="mt-2 text-[11px] text-text-muted">
              Plus {formatCurrency(toEmergencyFund)}/mo going to your cash cushion until it&apos;s
              finished.
            </p>
          )}
          <Link
            href="/finances"
            className="mt-3 inline-flex items-center gap-1 rounded-full bg-accent-amber px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            Update my finances <ChevronRight size={14} />
          </Link>
        </Card>

        <Card className="lg:col-span-1">
          <CardHeader
            title="Your risk position"
            subtitle="Drag to change it — your plan and split update immediately"
          />
          <RiskSlider
            value={profile.riskScore}
            interactive
            onChange={(v) =>
              updateProfile({
                ...profile,
                riskScore: v,
                riskLabel: riskFactor(v).label,
              })
            }
          />
          <p className="mt-3 text-[11px] leading-relaxed text-text-secondary">
            {riskFactor(profile.riskScore).blurb}
          </p>
        </Card>

        <Card className="lg:col-span-1">
          <CardHeader title="Allocation" subtitle="Where every dollar currently sits" />
          <PortfolioPie slices={summary.slices} total={summary.total} />
        </Card>
      </div>

      {/* Section added below the three: this month's plan */}
      <Card>
        <CardHeader
          title="This month's plan"
          subtitle="How your investable money is meant to be split"
          action={
            <Link href="/trade" className="text-xs text-brand hover:underline">
              Open day trading
            </Link>
          }
        />
        {safeAmount <= 0 ? (
          <p className="py-4 text-sm text-text-muted">
            Once there&apos;s money free to invest, your split appears here.{" "}
            <Link href="/finances" className="text-brand hover:underline">
              Add your finances
            </Link>
            .
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <PlanTile
                icon={<Wallet size={15} />}
                label="Investable this month"
                value={formatCurrency(safeAmount)}
                caption="What's genuinely spare after bills and your cushion"
              />
              <PlanTile
                icon={<TrendingUp size={15} />}
                label={`Long-term · ${split.longTermPct}%`}
                value={formatCurrency(split.longTerm)}
                caption="Diversified holdings you keep for years"
                accent="brand"
              />
              <PlanTile
                icon={<Bot size={15} />}
                label={`Day trading · ${split.dayTradingPct}%`}
                value={formatCurrency(split.dayTrading)}
                caption={`Up to ${formatCurrency(maxPositionValue(book))} on any single trade`}
                accent="amber"
              />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-text-muted">{split.rationale}</p>
          </>
        )}
      </Card>

      {/* Section added below the three: the two engines side by side */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Long-term portfolio"
            subtitle={`${portfolio.holdings.length} position${portfolio.holdings.length === 1 ? "" : "s"}`}
            action={
              <Link href="/markets" className="text-xs text-brand hover:underline">
                Markets
              </Link>
            }
          />
          <div className="divide-y divide-border">
            {holdings.length === 0 && (
              <p className="py-6 text-center text-sm text-text-muted">
                No positions yet.{" "}
                <Link href="/markets" className="text-brand hover:underline">
                  Find something to invest in
                </Link>
                .
              </p>
            )}
            {holdings.map(({ holding, value }) => {
              const gain = (priceFor(holding) - holding.costBasis) * holding.shares;
              const gainPct =
                holding.costBasis > 0
                  ? ((priceFor(holding) - holding.costBasis) / holding.costBasis) * 100
                  : 0;
              const pctOfPortfolio =
                overall.parts.longTermHoldings > 0
                  ? (value / overall.parts.longTermHoldings) * 100
                  : 0;
              return (
                <Link
                  key={holding.ticker}
                  href={`/markets/${holding.ticker}`}
                  className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-surface"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text-primary">{holding.ticker}</p>
                    <p className="truncate text-xs text-text-muted">{holding.name}</p>
                  </div>
                  <div className="flex items-center gap-4 text-right">
                    <span className="hidden w-12 text-xs text-text-secondary sm:inline">
                      {pctOfPortfolio.toFixed(0)}%
                    </span>
                    <span className="w-24 text-sm font-medium tabular-nums text-text-primary">
                      {formatCurrency(value)}
                    </span>
                    <span className="w-24 shrink-0 text-right">
                      {mounted && <ChangeBadge dollarChange={gain} pctChange={gainPct} size="sm" />}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Day-trading account"
            subtitle="Paper money — the bot never places a real order"
            action={
              <Link href="/trade" className="text-xs text-brand hover:underline">
                Open
              </Link>
            }
          />
          {book.monthlyBudget <= 0 ? (
            <p className="py-6 text-center text-sm text-text-muted">
              No day-trading budget set yet.{" "}
              <Link href="/trade" className="text-brand hover:underline">
                Set one up
              </Link>
              .
            </p>
          ) : (
            <dl className="space-y-2.5 text-sm">
              <Row label="Budget this month" value={formatCurrency(book.monthlyBudget)} />
              <Row label="Capital at work" value={formatCurrency(book.equity)} />
              <Row
                label="Max per trade"
                value={`${formatCurrency(maxPositionValue(book))} · ${book.maxPerTradePct}%`}
              />
              <Row
                label="Realized this month"
                value={formatCurrency(realizedThisMonth(book))}
                tone={realizedThisMonth(book) >= 0 ? "good" : "bad"}
              />
              <Row
                label="Profit swept to cash"
                value={formatCurrency(book.sweptToCash)}
                tone="good"
              />
              <p className="pt-1 text-[11px] leading-relaxed text-text-muted">
                Profits are moved out of the trading account as they&apos;re earned, so the bot never
                risks money it already made this month. Next month it may reuse about half of what it
                banked.
              </p>
            </dl>
          )}
        </Card>
      </div>

      <DashboardNews />
    </div>
  );
}

function Row({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad";
}) {
  const color =
    tone === "good" ? "text-status-good" : tone === "bad" ? "text-status-critical" : "text-text-primary";
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-text-secondary">{label}</dt>
      <dd className={`font-medium tabular-nums ${color}`}>{value}</dd>
    </div>
  );
}

function PlanTile({
  icon,
  label,
  value,
  caption,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  caption: string;
  accent?: "brand" | "amber";
}) {
  const tone =
    accent === "brand"
      ? "border-brand/25 bg-brand/5 text-brand"
      : accent === "amber"
        ? "border-accent-amber/30 bg-accent-amber-soft/40 text-accent-amber"
        : "border-border-strong bg-surface text-text-muted";
  return (
    <div className={`rounded-xl border p-3.5 ${tone}`}>
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide">
        {icon}
        {label}
      </p>
      <p className="stat-num mt-1 text-2xl font-medium text-text-primary">{value}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-text-muted">{caption}</p>
    </div>
  );
}

function GetStarted({
  plan,
  defaultAmount,
  onInvest,
  onDeposit,
}: {
  plan: StoredPlan | null;
  defaultAmount: number;
  onInvest: (picks: PlanPick[], amount: number) => void;
  onDeposit: (amount: number) => void;
}) {
  // The recommended figure, not a round number. `null` means "the user hasn't
  // typed" — the saved plan arrives from localStorage an render after this mounts,
  // so seeding state once would freeze the box on whatever was known at mount
  // (usually $0) and never show the recommendation at all.
  const [typed, setTyped] = useState<string | null>(null);
  const recommended = Math.max(0, Math.round(defaultAmount));
  const amount = typed ?? String(recommended);
  const amt = Number(amount) || 0;
  const hasPlan = Boolean(plan?.picks?.length);
  const edited = typed !== null && amt !== recommended;

  return (
    <Card className="border-brand/25 bg-gradient-to-br from-brand/5 to-accent-amber/5">
      <CardHeader
        title="Your recommended plan"
        subtitle="Screened for your risk level and horizon. Putting it to work splits the amount below across these holdings by weight — paper money, no real cash."
      />
      {plan?.personalization?.length ? (
        <ul className="mb-4 space-y-1 rounded-xl border border-brand/20 bg-brand/5 p-3">
          {plan.personalization.map((line) => (
            <li key={line} className="text-[11px] leading-relaxed text-text-secondary">
              • {line}
            </li>
          ))}
        </ul>
      ) : null}
      {hasPlan ? (
        <>
          <div className="mb-4 space-y-2.5">
            {plan!.picks.map((p) => (
              <div key={p.ticker} className="flex items-center gap-3">
                <span className="w-14 shrink-0 text-sm font-semibold text-text-primary">
                  {p.ticker}
                </span>
                <span className="h-1.5 flex-1 rounded-full bg-border-strong">
                  <span
                    className="block h-full rounded-full bg-brand"
                    style={{ width: `${p.allocationPct}%` }}
                  />
                </span>
                <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-brand">
                  {p.allocationPct}%
                </span>
                {/* The dollar figure each weight actually turns into, updating live
                    with the amount — a percentage alone doesn't tell you what you're
                    about to buy. */}
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-text-muted">
                  {formatCurrency((amt * p.allocationPct) / 100)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="mb-1 block text-xs text-text-secondary">
                Amount to invest
                <span className="ml-1.5 text-text-muted">· we recommend {formatCurrency(recommended)}</span>
              </span>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">$</span>
                <input
                  type="number"
                  min={0}
                  value={amount}
                  onChange={(e) => setTyped(e.target.value)}
                  className="w-40 rounded-lg border border-border-strong bg-surface py-2 pl-7 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
                />
              </div>
            </label>
            <button
              disabled={amt <= 0}
              onClick={() => onInvest(plan!.picks, amt)}
              className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
            >
              Put this money to work
            </button>
            <button
              onClick={() => amt > 0 && onDeposit(amt)}
              className="rounded-full border border-border-strong px-4 py-2.5 text-xs font-semibold text-text-secondary hover:bg-surface"
            >
              Just add cash to explore
            </button>
            {edited && (
              <button
                onClick={() => setTyped(null)}
                className="text-xs text-brand hover:underline"
              >
                Reset to {formatCurrency(recommended)}
              </button>
            )}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
            This is the long-term share of what&apos;s safe for you to invest this month — your
            day-trading budget is handled separately on the Day trading page. Money you put in is
            tracked as a contribution, so it never shows up as a gain.
          </p>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-text-secondary">
            Add paper cash, then head to Markets to make your first investment.
          </p>
          <button
            onClick={() => onDeposit(5000)}
            className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Add $5,000 to start
          </button>
        </div>
      )}
    </Card>
  );
}
