"use client";

import { use, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Star, MessageCircleQuestion, ArrowLeft, TrendingUp, TrendingDown } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { PerformanceChart } from "@/components/charts/PerformanceChart";
import { TimeframeToggle } from "@/components/charts/TimeframeToggle";
import {
  getSecurity,
  historyForTimeframe,
  HOLDINGS,
  changeOverTimeframe,
  NEWS,
} from "@/lib/mock-data";
import { formatCompactNumber, formatCurrency, formatDate, formatPct } from "@/lib/format";
import type { Timeframe } from "@/lib/types";
import { useAnnouncePage } from "@/lib/page-context";
import { useWatchlist } from "@/lib/watchlist-store";
import { openChatWithPrompt } from "@/lib/chat-bus";

export default function SecurityDetailPage({
  params,
}: {
  params: Promise<{ ticker: string }>;
}) {
  const { ticker } = use(params);
  const security = getSecurity(ticker);
  if (!security) notFound();

  useAnnouncePage("Markets", security.ticker);
  const [timeframe, setTimeframe] = useState<Timeframe>("1M");
  const [showBenchmark, setShowBenchmark] = useState(false);
  const { isWatched, toggle } = useWatchlist();

  const history = historyForTimeframe(security.history, timeframe, security.ticker);
  const { dollarChange, pctChange } = changeOverTimeframe(history);
  const holding = HOLDINGS.find((h) => h.ticker === security.ticker);
  const news = NEWS.filter((n) => n.ticker === security.ticker);
  const watched = isWatched(security.ticker);
  const positive = security.changeDay >= 0;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/markets" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary">
        <ArrowLeft size={14} /> Markets
      </Link>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-text-primary">{security.ticker}</h1>
            <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium uppercase text-text-muted border border-border-strong">
              {security.type === "fund" ? "ETF / Fund" : security.type}
            </span>
          </div>
          <p className="text-sm text-text-secondary">{security.name}</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="stat-num text-3xl font-medium text-text-primary">
              {formatCurrency(security.price, { maxFractionDigits: 2 })}
            </span>
            <ChangeBadge dollarChange={security.changeDay} pctChange={security.changeDayPct} />
            {positive ? (
              <TrendingUp size={16} className="text-status-good" />
            ) : (
              <TrendingDown size={16} className="text-status-critical" />
            )}
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => toggle(security.ticker)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
              watched
                ? "border-brand bg-brand/10 text-brand"
                : "border-border-strong text-text-secondary hover:border-brand hover:text-brand"
            }`}
          >
            <Star size={14} fill={watched ? "currentColor" : "none"} />
            {watched ? "On watchlist" : "Add to watchlist"}
          </button>
          <button
            onClick={() =>
              openChatWithPrompt(
                `Can you explain ${security.ticker} (${security.name}) in plain language, and how it might fit my portfolio given my risk profile?`,
              )
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            <MessageCircleQuestion size={14} />
            Ask AI about this
          </button>
        </div>
      </div>

      {/* Chart */}
      <Card>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <CardHeader title="Price" />
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={showBenchmark}
                onChange={(e) => setShowBenchmark(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border-strong accent-[var(--brand)]"
              />
              Compare to {security.benchmark}
            </label>
            <TimeframeToggle value={timeframe} onChange={setTimeframe} />
          </div>
        </div>
        <PerformanceChart
          data={history}
          timeframe={timeframe}
          showBenchmark={showBenchmark}
          benchmarkLabel={security.benchmark}
        />
        <div className="mt-2 text-xs text-text-muted">
          {formatPct(pctChange, { showSign: true })} over this range · historically averaged{" "}
          {formatPct(security.historicalAnnualReturnPct, { showSign: true, digits: 1 })}/yr
        </div>
      </Card>

      {/* Key stats */}
      <Card>
        <CardHeader title="Key stats" />
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          {security.type === "bond" ? (
            <>
              <Stat label="Yield" value={formatPct(security.yieldPct ?? 0, { digits: 2 })} />
              <Stat label="Coupon" value={formatPct(security.couponPct ?? 0, { digits: 2 })} />
              <Stat label="Maturity" value={security.maturityDate ?? "—"} />
              <Stat label="Credit rating" value={security.creditRating ?? "—"} />
              <Stat label="52-wk range" value={`${formatCurrency(security.week52Low ?? 0, { maxFractionDigits: 2 })} – ${formatCurrency(security.week52High ?? 0, { maxFractionDigits: 2 })}`} />
            </>
          ) : (
            <>
              {security.marketCap && <Stat label="Market cap" value={formatCompactNumber(security.marketCap)} />}
              {security.peRatio && <Stat label="P/E ratio" value={security.peRatio.toFixed(1)} />}
              {security.expenseRatioPct !== undefined && (
                <Stat label="Expense ratio" value={formatPct(security.expenseRatioPct, { digits: 2 })} />
              )}
              <Stat label="Dividend yield" value={formatPct(security.dividendYieldPct ?? 0, { digits: 2 })} />
              <Stat label="52-wk range" value={`${formatCurrency(security.week52Low ?? 0, { maxFractionDigits: 2 })} – ${formatCurrency(security.week52High ?? 0, { maxFractionDigits: 2 })}`} />
              {security.volume && <Stat label="Volume" value={formatCompactNumber(security.volume)} />}
            </>
          )}
        </dl>
      </Card>

      {/* AI summary module */}
      <Card>
        <CardHeader title="What is this, and why does it matter" subtitle="Plain-language summary" />
        <p className="text-sm text-text-secondary leading-relaxed">{security.description}</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-status-good">
              What could make it go up
            </p>
            <ul className="space-y-1 text-sm text-text-secondary">
              {security.catalystsUp.map((c) => (
                <li key={c} className="flex gap-1.5">
                  <span className="text-status-good">+</span>
                  {c}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-status-critical">
              What could make it go down
            </p>
            <ul className="space-y-1 text-sm text-text-secondary">
              {security.catalystsDown.map((c) => (
                <li key={c} className="flex gap-1.5">
                  <span className="text-status-critical">−</span>
                  {c}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {holding && (
          <div className="mt-5 rounded-xl border border-brand/20 bg-brand/5 p-3.5">
            <p className="text-xs font-semibold text-brand">Why it&apos;s in your portfolio</p>
            <p className="mt-1 text-sm text-text-secondary">{holding.whyRecommended}</p>
            <p className="mt-1 text-xs text-text-muted">
              Target allocation: {holding.allocationTargetPct}% of portfolio · Added{" "}
              {formatDate(holding.addedAt, { month: "short", day: "numeric", year: "numeric" })}
            </p>
          </div>
        )}

        {!holding && (
          <Link
            href="#"
            onClick={(e) => {
              e.preventDefault();
              openChatWithPrompt(
                `Would ${security.ticker} (${security.name}) be a good fit for my portfolio, and if so at what allocation? Please walk through your reasoning.`,
              );
            }}
            className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:border-brand hover:text-brand"
          >
            Get a recommendation for how this fits my portfolio
          </Link>
        )}
      </Card>

      {/* News */}
      {news.length > 0 && (
        <Card>
          <CardHeader title="Recent news" />
          <ul className="space-y-4">
            {news.map((n) => (
              <li key={n.id}>
                <p className="text-sm font-medium text-text-primary">{n.headline}</p>
                <p className="text-xs text-text-secondary">{n.summary}</p>
                <p className="mt-0.5 text-[11px] text-text-muted">
                  {n.source} · {formatDate(n.date, { month: "short", day: "numeric" })}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="font-medium text-text-primary">{value}</dd>
    </div>
  );
}
