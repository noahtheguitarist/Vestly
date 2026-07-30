"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, TrendingUp } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { PerformanceChart } from "@/components/charts/PerformanceChart";
import { TimeframeToggle } from "@/components/charts/TimeframeToggle";
import { AllocationDonut } from "@/components/charts/AllocationDonut";
import { RiskSlider } from "@/components/charts/RiskSlider";
import { Sparkline } from "@/components/charts/Sparkline";
import { DashboardNews } from "@/components/news/DashboardNews";
import {
  ACTIVITY_FEED,
  changeOverTimeframe,
  getSecurity,
  historyForTimeframe,
  portfolioHistory,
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
} from "@/lib/portfolio-store";
import { formatCurrency, formatDate } from "@/lib/format";
import type { Timeframe } from "@/lib/types";
import { useAnnouncePage } from "@/lib/page-context";

export default function DashboardPage() {
  useAnnouncePage("Dashboard");
  const [timeframe, setTimeframe] = useState<Timeframe>("1M");
  const [showBenchmark, setShowBenchmark] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const { data: portfolio } = usePortfolio();
  const { profile } = useProfile();
  const totalPortfolio = totalValue(portfolio);
  const investedValue = holdingsValue(portfolio);

  const history = portfolioHistory(timeframe);
  const { dollarChange, pctChange } = changeOverTimeframe(history);
  const allocation = allocationFrom(portfolio);
  const holdings = topHoldingsFrom(portfolio, 5);
  const { amount: safeAmount, reasons } = safeToInvest(FINANCIAL_INTAKE);

  // KPI tiles — three timeframe returns + cash on hand
  const dayChange = changeOverTimeframe(portfolioHistory("1D"));
  const yearChange = changeOverTimeframe(portfolioHistory("1Y"));
  const allChange = changeOverTimeframe(portfolioHistory("ALL"));

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Portfolio value header */}
      <div>
        <p className="text-sm text-text-muted">Total portfolio value</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-3">
          <h1 className="stat-num text-4xl font-medium tracking-tight text-text-primary md:text-5xl">
            {formatCurrency(totalPortfolio, { maxFractionDigits: 2 })}
          </h1>
          {mounted && <ChangeBadge dollarChange={dollarChange} pctChange={pctChange} />}
          <span className="text-xs text-text-muted">
            {timeframe === "1D" ? "today" : timeframe === "ALL" ? "all-time" : `past ${timeframeWord(timeframe)}`}
          </span>
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Today" value={formatCurrency(dayChange.dollarChange)} pct={dayChange.pctChange} mounted={mounted} />
        <StatTile label="Past year" value={formatCurrency(yearChange.dollarChange)} pct={yearChange.pctChange} mounted={mounted} />
        <StatTile label="All-time" value={formatCurrency(allChange.dollarChange)} pct={allChange.pctChange} mounted={mounted} />
        <StatTile label="Cash on hand" value={formatCurrency(portfolio.cash)} accent="amber" caption={`${formatCurrency(investedValue)} invested`} />
      </div>

      {/* Performance graph */}
      <Card>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <CardHeader title="Performance" />
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={showBenchmark}
                onChange={(e) => setShowBenchmark(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border-strong accent-[var(--brand)]"
              />
              Compare to S&amp;P 500
            </label>
            <TimeframeToggle value={timeframe} onChange={setTimeframe} />
          </div>
        </div>
        {mounted ? (
          <PerformanceChart data={history} timeframe={timeframe} showBenchmark={showBenchmark} />
        ) : (
          <div className="h-[260px]" />
        )}
        <p className="mt-3 text-xs text-text-muted">
          Paper gains and losses aren&apos;t realized until you sell. Your time horizon is{" "}
          {FINANCIAL_INTAKE.timeHorizonYears} years — short-term swings matter far less than the
          long-term trend.{" "}
          <Link href="/learn" className="text-brand hover:underline">
            Learn why volatility is normal
          </Link>
          .
        </p>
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

function timeframeWord(tf: Timeframe): string {
  switch (tf) {
    case "1W":
      return "week";
    case "1M":
      return "month";
    case "1Y":
      return "year";
    default:
      return "";
  }
}
