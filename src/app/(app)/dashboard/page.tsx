"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, TrendingUp, LineChart } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { AllocationDonut } from "@/components/charts/AllocationDonut";
import { RiskSlider } from "@/components/charts/RiskSlider";
import { Sparkline } from "@/components/charts/Sparkline";
import { DashboardNews } from "@/components/news/DashboardNews";
import {
  ACTIVITY_FEED,
  changeOverTimeframe,
  getSecurity,
  historyForTimeframe,
  safeToInvest,
  FINANCIAL_INTAKE,
} from "@/lib/mock-data";
import { useProfile } from "@/lib/profile-store";
import {
  usePortfolio,
  totalValue,
  holdingsValue,
  topHoldingsFrom,
  allocationFrom,
  priceFor,
  type PlanPick,
} from "@/lib/portfolio-store";
import { formatCurrency, formatDate } from "@/lib/format";
import type { Timeframe } from "@/lib/types";
import { useAnnouncePage } from "@/lib/page-context";

export default function DashboardPage() {
  useAnnouncePage("Dashboard");
  const timeframe: Timeframe = "1M";
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const { data: portfolio, investPlan, deposit } = usePortfolio();
  const { profile } = useProfile();
  const totalPortfolio = totalValue(portfolio);
  const investedValue = holdingsValue(portfolio);
  const empty = portfolio.holdings.length === 0 && portfolio.cash === 0;

  // Real return since purchase (no fabricated daily/yearly history).
  const totalCost = portfolio.holdings.reduce((s, h) => s + h.costBasis * h.shares, 0);
  const totalGain = investedValue - totalCost;
  const totalGainPct = totalCost > 0 ? (totalGain / totalCost) * 100 : 0;

  const allocation = allocationFrom(portfolio);
  const holdings = topHoldingsFrom(portfolio, 5);
  const { amount: safeAmount, reasons } = safeToInvest(FINANCIAL_INTAKE);

  // Recommended plan saved at onboarding (for the get-started card).
  const [plan, setPlan] = useState<{ picks: PlanPick[] } | null>(null);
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
      {/* Portfolio value header */}
      <div>
        <p className="text-sm text-text-muted">Total portfolio value</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-3">
          <h1 className="stat-num text-4xl font-medium tracking-tight text-text-primary md:text-5xl">
            {formatCurrency(totalPortfolio, { maxFractionDigits: 2 })}
          </h1>
          {mounted && !empty && totalCost > 0 && (
            <>
              <ChangeBadge dollarChange={totalGain} pctChange={totalGainPct} />
              <span className="text-xs text-text-muted">total return since you invested</span>
            </>
          )}
        </div>
      </div>

      {/* Get started — shown until the user funds the account */}
      {empty && <GetStarted plan={plan} onInvest={investPlan} onDeposit={deposit} />}

      {/* KPI tiles — real numbers, no fabricated history */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Invested" value={formatCurrency(investedValue)} caption={`${portfolio.holdings.length} position${portfolio.holdings.length === 1 ? "" : "s"}`} />
        <StatTile
          label="Total return"
          value={formatCurrency(totalGain)}
          pct={totalCost > 0 ? totalGainPct : undefined}
          mounted={mounted}
          caption={totalCost > 0 ? undefined : "once you invest"}
        />
        <StatTile label="Cash on hand" value={formatCurrency(portfolio.cash)} accent="amber" />
        <StatTile label="Total value" value={formatCurrency(totalPortfolio)} caption="cash + holdings" />
      </div>

      {/* Performance */}
      <Card>
        <CardHeader title="Performance" />
        {empty ? (
          <div className="flex h-[200px] flex-col items-center justify-center gap-2 text-center text-sm text-text-muted">
            <LineChart size={26} className="opacity-40" />
            <p>Your performance chart appears once you invest.</p>
          </div>
        ) : (
          <div className="flex h-[200px] flex-col items-center justify-center gap-1.5 px-4 text-center">
            <p className="stat-num text-3xl font-medium text-text-primary">
              {formatCurrency(totalPortfolio)}
            </p>
            {totalCost > 0 && (
              <p className={`text-sm font-medium ${totalGain >= 0 ? "text-status-good" : "text-status-critical"}`}>
                {totalGain >= 0 ? "+" : ""}
                {formatCurrency(totalGain)} ({totalGainPct.toFixed(1)}%) since you invested
              </p>
            )}
            <p className="mt-1 max-w-md text-xs text-text-muted">
              We track your portfolio from your first investment — the daily trend line fills in over
              the coming days.{" "}
              <Link href="/learn" className="text-brand hover:underline">
                Why short-term swings don&apos;t matter much
              </Link>
              .
            </p>
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Safe-to-invest callout */}
        <Card className="lg:col-span-1 bg-accent-amber-soft/50 border-accent-amber/30">
          <p className="text-xs font-medium uppercase tracking-wide text-accent-amber">Safe to invest this month</p>
          <p className="stat-num mt-1 text-3xl font-medium text-text-primary">{formatCurrency(safeAmount)}</p>
          <p className="mt-1 text-xs text-text-secondary">
            {reasons.length > 0
              ? reasons[0]
              : "After your bills and a fully-funded emergency cushion, this is what's actually free — not a target, just what's left over."}
          </p>
          <Link
            href="/finances"
            className="mt-3 inline-flex items-center gap-1 rounded-full bg-accent-amber px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            Put this to work <ChevronRight size={14} />
          </Link>
        </Card>

        {/* Risk score */}
        <Card className="lg:col-span-1">
          <CardHeader
            title="Your risk position"
            action={
              <Link href="/profile" className="text-xs text-brand hover:underline">
                Adjust
              </Link>
            }
          />
          <RiskSlider value={profile.riskScore} />
        </Card>

        {/* Allocation breakdown */}
        <Card className="lg:col-span-1">
          <CardHeader title="Allocation" subtitle="How your money is split by asset class" />
          <AllocationDonut data={allocation} />
        </Card>
      </div>

      {/* Top holdings */}
      <Card>
        <CardHeader title="Top holdings" subtitle="By % of portfolio" />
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
            const sec = getSecurity(holding.ticker);
            const hHistory = sec ? historyForTimeframe(sec.history, timeframe, holding.ticker) : null;
            const change = hHistory
              ? changeOverTimeframe(hHistory)
              : {
                  dollarChange: (priceFor(holding) - holding.costBasis) * holding.shares,
                  pctChange:
                    holding.costBasis > 0
                      ? ((priceFor(holding) - holding.costBasis) / holding.costBasis) * 100
                      : 0,
                };
            const pctOfPortfolio = totalPortfolio > 0 ? (value / totalPortfolio) * 100 : 0;
            return (
              <Link
                key={holding.ticker}
                href={`/markets/${holding.ticker}`}
                className="flex items-center justify-between gap-3 py-3 hover:bg-surface -mx-2 px-2 rounded-lg transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-primary">{holding.ticker}</p>
                  <p className="truncate text-xs text-text-muted">{holding.name}</p>
                </div>
                <div className="flex items-center gap-4 text-right sm:gap-6">
                  {mounted && hHistory && (
                    <span className="hidden shrink-0 md:inline">
                      <Sparkline data={hHistory.map((p) => p.value)} positive={change.pctChange >= 0} idKey={holding.ticker} />
                    </span>
                  )}
                  <span className="hidden w-12 text-xs text-text-secondary sm:inline">
                    {pctOfPortfolio.toFixed(1)}%
                  </span>
                  <span className="w-24 text-sm font-medium text-text-primary tabular-nums">
                    {formatCurrency(value)}
                  </span>
                  <span className="w-24 shrink-0 text-right">
                    {mounted && <ChangeBadge dollarChange={change.dollarChange} pctChange={change.pctChange} size="sm" />}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </Card>

      {/* Recent activity */}
      <Card>
        <CardHeader title="Recent activity" />
        <ul className="space-y-4">
          {ACTIVITY_FEED.map((event) => (
            <li key={event.id} className="flex gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
                <TrendingUp size={14} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-text-primary">{event.title}</p>
                <p className="text-xs text-text-secondary">{event.why}</p>
                <p className="mt-0.5 text-[11px] text-text-muted">{formatDate(event.date, { month: "short", day: "numeric" })}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {/* Personalized news for your holdings */}
      <DashboardNews />

      {portfolio.cash > 0 && (
        <p className="text-center text-xs text-text-muted">
          {formatCurrency(portfolio.cash)} sitting uninvested in cash.{" "}
          <Link href="/markets" className="text-brand hover:underline">
            Put it to work
          </Link>
        </p>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  pct,
  caption,
  accent,
  mounted = true,
}: {
  label: string;
  value: string;
  pct?: number;
  caption?: string;
  accent?: "amber";
  mounted?: boolean;
}) {
  const up = (pct ?? 0) >= 0;
  const pctColor = pct === undefined ? "" : up ? "text-status-good" : "text-status-critical";
  return (
    <Card padded={false} className="p-3.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-text-muted">{label}</p>
      <p
        className={`stat-num mt-1 text-xl font-medium ${
          accent === "amber" ? "text-accent-amber" : "text-text-primary"
        }`}
      >
        {value}
      </p>
      {pct !== undefined ? (
        <p className={`mt-0.5 text-xs font-medium tabular-nums ${mounted ? pctColor : "text-text-muted"}`}>
          {mounted ? `${up ? "▲" : "▼"} ${Math.abs(pct).toFixed(2)}%` : "—"}
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-text-muted">{caption}</p>
      )}
    </Card>
  );
}

function GetStarted({
  plan,
  onInvest,
  onDeposit,
}: {
  plan: { picks: PlanPick[] } | null;
  onInvest: (picks: PlanPick[], amount: number) => void;
  onDeposit: (amount: number) => void;
}) {
  const [amount, setAmount] = useState("5000");
  const amt = Number(amount) || 0;
  const hasPlan = Boolean(plan?.picks?.length);

  return (
    <Card className="border-brand/25 bg-gradient-to-br from-brand/5 to-accent-amber/5">
      <CardHeader
        title="Get started"
        subtitle="You haven't invested yet. Put money in to begin — paper money, no real cash."
      />
      {hasPlan ? (
        <>
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-text-muted">
            Your recommended allocation
          </p>
          <div className="mb-4 space-y-2">
            {plan!.picks.map((p) => (
              <div key={p.ticker} className="flex items-center gap-3">
                <span className="w-14 shrink-0 text-sm font-semibold text-text-primary">{p.ticker}</span>
                <span className="h-1.5 flex-1 rounded-full bg-border-strong">
                  <span className="block h-full rounded-full bg-brand" style={{ width: `${p.allocationPct}%` }} />
                </span>
                <span className="w-10 shrink-0 text-right text-sm font-semibold text-brand tabular-nums">
                  {p.allocationPct}%
                </span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="mb-1 block text-xs text-text-secondary">Amount to invest</span>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">$</span>
                <input
                  type="number"
                  min={0}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-40 rounded-lg border border-border-strong bg-surface py-2 pl-7 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
                />
              </div>
            </label>
            <button
              disabled={amt <= 0}
              onClick={() => onInvest(plan!.picks, amt)}
              className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
            >
              Invest this plan
            </button>
            <button
              onClick={() => amt > 0 && onDeposit(amt)}
              className="rounded-full border border-border-strong px-4 py-2.5 text-xs font-semibold text-text-secondary hover:bg-surface"
            >
              Just add cash to explore
            </button>
          </div>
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
