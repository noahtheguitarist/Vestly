"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Star,
  MessageCircleQuestion,
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Loader2,
  ExternalLink,
  ArrowLeftRight,
} from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { PerformanceChart } from "@/components/charts/PerformanceChart";
import { TimeframeToggle } from "@/components/charts/TimeframeToggle";
import { ComparePanel } from "@/components/markets/ComparePanel";
import { ProjectionCard } from "@/components/markets/ProjectionCard";
import { getSecurity, historyForTimeframe, HOLDINGS, changeOverTimeframe } from "@/lib/mock-data";
import { formatCompactNumber, formatCurrency, formatDate, formatPct } from "@/lib/format";
import type { NewsItem, PricePoint, Security, Timeframe } from "@/lib/types";
import { useAnnouncePage } from "@/lib/page-context";
import { useWatchlist } from "@/lib/watchlist-store";
import { openChatWithPrompt } from "@/lib/chat-bus";
import { usePortfolio } from "@/lib/portfolio-store";
import { TradePanel } from "@/components/trade/TradePanel";

export default function SecurityDetailPage({
  params,
}: {
  params: Promise<{ ticker: string }>;
}) {
  const { ticker } = use(params);
  const upper = ticker.toUpperCase();
  const mock = getSecurity(ticker);

  useAnnouncePage("Markets", upper);
  const [timeframe, setTimeframe] = useState<Timeframe>("1M");
  const [showBenchmark, setShowBenchmark] = useState(false);
  const { isWatched, toggle } = useWatchlist();
  const { data: portfolio, buy, sell, sharesOwned, deposit } = usePortfolio();
  const [tradeOpen, setTradeOpen] = useState(false);
  const [security, setSecurity] = useState<Security | null | undefined>(mock ?? undefined);
  const [source, setSource] = useState<"live" | "sample">("sample");
  const [throttled, setThrottled] = useState(false);
  /** Bumped by the retry button to re-run the resolve effect. */
  const [attemptKey, setAttemptKey] = useState(0);
  /**
   * Which lookup gave up, rather than a bare boolean.
   *
   * Recording the attempt it belongs to means changing ticker or hitting retry
   * clears the failure by making this stop matching — nothing has to write state
   * back from inside the effect, and there is no window where a fresh lookup
   * renders under the previous one's error.
   */
  const attemptId = `${upper}:${attemptKey}`;
  const [stalledFor, setStalledFor] = useState<string | null>(null);
  const stalled = stalledFor === attemptId;
  const [news, setNews] = useState<NewsItem[]>([]);
  const [liveHistory, setLiveHistory] = useState<PricePoint[] | null>(null);
  const [historyFrom, setHistoryFrom] = useState<string | null>(null);

  // Price history for whichever range is selected. Long ranges come from Yahoo,
  // which reaches back to the listing date rather than the two years the
  // market-data plan returns.
  useEffect(() => {
    let cancelled = false;
    setLiveHistory(null);
    fetch(
      `/api/market/history?ticker=${encodeURIComponent(upper)}&tf=${timeframe}` +
        `&benchmark=${showBenchmark ? 1 : 0}`,
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.series?.length) return;
        setLiveHistory(
          d.series.map((p: { date: string; value: number; benchmarkValue?: number }) => ({
            date: p.date,
            value: p.value,
            benchmarkValue: p.benchmarkValue ?? p.value,
          })),
        );
        setHistoryFrom(d.firstDate ?? null);
      })
      .catch(() => {
        /* the embedded series still renders */
      });
    return () => {
      cancelled = true;
    };
  }, [upper, timeframe, showBenchmark]);

  // Resolve the security (mock tickers get live numbers overlaid; unknown tickers come fully from Polygon).
  // A 503 means the market-data quota is momentarily exhausted, not that the ticker
  // is bogus — so it backs off and retries rather than rendering "page not found".
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    // The free market-data tier allows only a handful of requests a minute, so a
    // cold lookup can legitimately sit in a queue. Explain that rather than showing
    // a spinner that looks stuck.
    const slowTimer = setTimeout(() => {
      if (!cancelled) setThrottled(true);
    }, 5000);

    // Every way out of this fetch has to reach something the user can act on. An
    // exhausted retry budget, a 500, or a dropped connection each used to leave
    // `security` at `undefined` for good, which renders as a spinner — a page that
    // had permanently failed looked exactly like one still loading. Say so instead,
    // and offer the retry.
    function giveUp() {
      if (cancelled) return;
      clearTimeout(slowTimer);
      // Sample data is a real answer; keep showing it rather than an error.
      if (!mock) setStalledFor(attemptId);
    }

    function load(attempt: number) {
      fetch(`/api/market/security?ticker=${encodeURIComponent(upper)}`)
        .then(async (r) => {
          if (cancelled) return;
          if (r.ok) {
            const data = await r.json();
            setSecurity(data.security);
            setSource(data.source);
            setThrottled(false);
            clearTimeout(slowTimer);
            return;
          }
          if (r.status === 503 && attempt < 4) {
            setThrottled(true);
            // Polygon's window is a minute wide; spread retries across it.
            timer = setTimeout(() => load(attempt + 1), 15_000);
            return;
          }
          if (r.status === 404 && !mock) {
            setSecurity(null);
            return;
          }
          giveUp();
        })
        .catch(giveUp);
    }

    load(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(slowTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upper, attemptKey]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/market/news?ticker=${encodeURIComponent(upper)}&name=${encodeURIComponent(security?.name ?? upper)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setNews(d.news ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [upper]);

  if (security === null) notFound();
  if (security === undefined) {
    return stalled ? (
      <DetailUnavailable ticker={upper} onRetry={() => setAttemptKey((n) => n + 1)} />
    ) : (
      <DetailSkeleton ticker={upper} throttled={throttled} />
    );
  }

  // Real history for the selected range, with the embedded series as the fallback.
  // The security payload only carries what Polygon's free tier returns (about two
  // years), so 5Y/10Y/Max would otherwise flat-line into simulated data — the
  // whole point of the longer buttons is that they show real decades.
  const history =
    liveHistory && liveHistory.length > 1
      ? liveHistory
      : historyForTimeframe(security.history, timeframe, security.ticker);
  const { pctChange } = changeOverTimeframe(history);
  const holding = HOLDINGS.find((h) => h.ticker === security.ticker);
  const watched = isWatched(security.ticker);
  const positive = security.changeDay >= 0;
  const hasNarrative = Boolean(security.description) || security.catalystsUp.length > 0;
  const owned = sharesOwned(security.ticker);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between">
        <Link href="/markets" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary">
          <ArrowLeft size={14} /> Markets
        </Link>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            source === "live"
              ? "border-status-good/30 bg-status-good/10 text-status-good"
              : "border-border-strong bg-surface text-text-muted"
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${source === "live" ? "bg-status-good" : "bg-text-muted"}`} />
          {source === "live" ? "Live data" : "Sample data"}
        </span>
      </div>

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

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTradeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-status-good px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            <ArrowLeftRight size={14} />
            {owned > 0 ? "Buy / Sell" : "Buy"}
          </button>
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
            className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-3.5 py-2 text-xs font-semibold text-text-secondary hover:border-brand hover:text-brand"
          >
            <MessageCircleQuestion size={14} />
            Ask AI
          </button>
        </div>
      </div>

      {owned > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-brand/20 bg-brand/5 px-4 py-2.5 text-sm">
          <span className="text-text-secondary">
            You own <span className="font-semibold text-text-primary">{owned.toFixed(4).replace(/\.?0+$/, "")}</span> shares
          </span>
          <span className="font-medium text-text-primary tabular-nums">
            {formatCurrency(owned * security.price)}
          </span>
        </div>
      )}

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
          {formatPct(pctChange, { showSign: true })} over this range
          {/* What the chart actually covers. "Max" means different things for a
              1984 listing and a 2021 IPO, and saying so is more useful than a
              label that implies the same span for both. */}
          {liveHistory && historyFrom && (timeframe === "ALL" || timeframe === "10Y") && (
            <> · from {formatDate(historyFrom, { month: "short", year: "numeric" })}</>
          )}
          {security.historicalAnnualReturnPct !== 0 && (
            <>
              {" "}
              · historically averaged{" "}
              {formatPct(security.historicalAnnualReturnPct, { showSign: true, digits: 1 })}/yr
            </>
          )}
        </div>
      </Card>

      {/* Compare against the benchmark or any other US security */}
      <Card>
        <CardHeader
          title="Compare"
          subtitle="Line this up against the S&P 500 or any other stock, ETF or fund"
        />
        <ComparePanel baseTicker={upper} />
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
              <Stat label="52-wk range" value={rangeText(security)} />
            </>
          ) : (
            <>
              {security.marketCap ? <Stat label="Market cap" value={formatCompactNumber(security.marketCap)} /> : null}
              {security.peRatio ? <Stat label="P/E ratio" value={security.peRatio.toFixed(1)} /> : null}
              {security.expenseRatioPct !== undefined && (
                <Stat label="Expense ratio" value={formatPct(security.expenseRatioPct, { digits: 2 })} />
              )}
              {security.dividendYieldPct !== undefined && (
                <Stat label="Dividend yield" value={formatPct(security.dividendYieldPct, { digits: 2 })} />
              )}
              <Stat label="52-wk range" value={rangeText(security)} />
              {security.volume ? <Stat label="Volume" value={formatCompactNumber(security.volume)} /> : null}
            </>
          )}
        </dl>
      </Card>

      <ProjectionCard security={security} />

      {/* AI summary module */}
      <Card>
        <CardHeader title="What is this, and why does it matter" subtitle="Plain-language summary" />
        {hasNarrative ? (
          <>
            {security.description && (
              <p className="text-sm text-text-secondary leading-relaxed">{security.description}</p>
            )}
            {(security.catalystsUp.length > 0 || security.catalystsDown.length > 0) && (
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
            )}
          </>
        ) : (
          <p className="text-sm text-text-secondary leading-relaxed">
            Vestly hasn&apos;t written a full breakdown for {security.ticker} yet — ask the assistant
            for a plain-language explanation of what it is, how it&apos;s performed, and what could move
            it up or down.
          </p>
        )}

        {holding ? (
          <div className="mt-5 rounded-xl border border-brand/20 bg-brand/5 p-3.5">
            <p className="text-xs font-semibold text-brand">Why it&apos;s in your portfolio</p>
            <p className="mt-1 text-sm text-text-secondary">{holding.whyRecommended}</p>
            <p className="mt-1 text-xs text-text-muted">
              Target allocation: {holding.allocationTargetPct}% of portfolio · Added{" "}
              {formatDate(holding.addedAt, { month: "short", day: "numeric", year: "numeric" })}
            </p>
          </div>
        ) : (
          <button
            onClick={() =>
              openChatWithPrompt(
                `Would ${security.ticker} (${security.name}) be a good fit for my portfolio, and if so at what allocation? Please walk through your reasoning.`,
              )
            }
            className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:border-brand hover:text-brand"
          >
            Get a recommendation for how this fits my portfolio
          </button>
        )}
      </Card>

      {/* News */}
      {news.length > 0 && (
        <Card>
          <CardHeader title="Recent news" />
          <ul className="space-y-4">
            {news.map((n) => (
              <li key={n.id}>
                {n.url ? (
                  <a
                    href={n.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-start gap-1 text-sm font-medium text-text-primary hover:text-brand"
                  >
                    {n.headline}
                    <ExternalLink size={12} className="mt-0.5 shrink-0 opacity-0 group-hover:opacity-100" />
                  </a>
                ) : (
                  <p className="text-sm font-medium text-text-primary">{n.headline}</p>
                )}
                {n.summary && <p className="text-xs text-text-secondary">{n.summary}</p>}
                <p className="mt-0.5 text-[11px] text-text-muted">
                  {n.source} · {formatDate(n.date, { month: "short", day: "numeric" })}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {tradeOpen && (
        <TradePanel
          security={{
            ticker: security.ticker,
            name: security.name,
            type: security.type,
            price: security.price,
          }}
          cash={portfolio.cash}
          sharesOwned={owned}
          onBuy={(shares) =>
            buy({
              ticker: security.ticker,
              name: security.name,
              type: security.type,
              price: security.price,
              shares,
            })
          }
          onSell={(shares) => sell(security.ticker, security.price, shares)}
          onDeposit={deposit}
          onClose={() => setTradeOpen(false)}
        />
      )}
    </div>
  );
}

function rangeText(security: Security): string {
  if (security.week52Low === undefined || security.week52High === undefined) return "—";
  return `${formatCurrency(security.week52Low, { maxFractionDigits: 2 })} – ${formatCurrency(
    security.week52High,
    { maxFractionDigits: 2 },
  )}`;
}

function DetailSkeleton({ ticker, throttled }: { ticker: string; throttled?: boolean }) {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/markets" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary">
        <ArrowLeft size={14} /> Markets
      </Link>
      <div className="flex items-center gap-2 text-text-muted">
        <Loader2 size={18} className="animate-spin" />
        <span className="text-sm">Loading {ticker}…</span>
      </div>
      {throttled && (
        <p className="max-w-lg text-xs leading-relaxed text-text-muted">
          Waiting on the market data feed — the free plan allows only a few requests a minute, so
          the first load of a new ticker can take up to a minute. This isn&apos;t a problem with{" "}
          {ticker}, and it&apos;ll be instant next time.
        </p>
      )}
      <Card>
        <div className="h-[260px] animate-pulse rounded-lg bg-surface" />
      </Card>
    </div>
  );
}

/** The end of the line for a lookup that never landed — never a dead spinner. */
function DetailUnavailable({ ticker, onRetry }: { ticker: string; onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/markets" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary">
        <ArrowLeft size={14} /> Markets
      </Link>
      <Card>
        <h1 className="text-lg font-semibold text-text-primary">
          Couldn&apos;t load {ticker} right now
        </h1>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-text-secondary">
          The market data feed didn&apos;t answer. That&apos;s about the feed, not about {ticker} —
          the free plan allows only a few requests a minute, and a busy stretch can use them all up.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Try again
          </button>
          <Link
            href="/markets"
            className="rounded-full border border-border-strong px-5 py-2.5 text-sm font-medium text-text-secondary hover:bg-surface"
          >
            Back to Markets
          </Link>
        </div>
      </Card>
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
