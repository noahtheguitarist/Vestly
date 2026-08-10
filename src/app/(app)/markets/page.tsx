"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Search, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { SECURITIES } from "@/lib/mock-data";
import { formatCompactNumber, formatCurrency, formatPct } from "@/lib/format";
import type { SecurityType } from "@/lib/types";
import { useAnnouncePage } from "@/lib/page-context";

type Tab = "stock" | "fund" | "bond";
const TABS: { key: Tab; label: string }[] = [
  { key: "stock", label: "Stocks" },
  { key: "fund", label: "Funds / ETFs" },
  { key: "bond", label: "Bonds" },
];

interface SearchResult {
  ticker: string;
  name: string;
  type: SecurityType;
  price?: number;
  changeDay?: number;
  changeDayPct?: number;
  marketCap?: number;
  yieldPct?: number;
}

export default function MarketsPage() {
  useAnnouncePage("Markets");
  const [tab, setTab] = useState<Tab>("stock");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [source, setSource] = useState<"live" | "sample">("sample");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // One-time data-source check for the badge.
  useEffect(() => {
    fetch("/api/market/status")
      .then((r) => r.json())
      .then((d) => setSource(d.source === "live" ? "live" : "sample"))
      .catch(() => setSource("sample"));
  }, []);

  // Debounced search against the live/sample API.
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/market/search?q=${encodeURIComponent(query)}&type=${tab}`,
        );
        const data = await res.json();
        setResults(data.results ?? []);
        if (data.source) setSource(data.source);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [query, tab]);

  // Landing state (no query) shows curated trending names for the active tab.
  const trending = useMemo(
    () =>
      SECURITIES.filter((s) => s.type === tab)
        .map((s) => ({
          ticker: s.ticker,
          name: s.name,
          type: s.type,
          price: s.price,
          changeDay: s.changeDay,
          changeDayPct: s.changeDayPct,
          marketCap: s.marketCap,
          yieldPct: s.yieldPct,
        }))
        .sort((a, b) => Math.abs((b.changeDayPct ?? 0)) - Math.abs((a.changeDayPct ?? 0)))
        .slice(0, 8),
    [tab],
  );

  /**
   * Live quotes for the trending names, keyed by ticker.
   *
   * The curated list is a fixed set of well-known tickers, but its prices were the
   * reference figures baked into the sample data — so the landing page sat under a
   * green "Live data" badge quoting a months-old price for NVDA. The names stay
   * curated; the numbers come from the market.
   */
  const [quotes, setQuotes] = useState<Record<string, Partial<SearchResult>>>({});
  const [quotesLive, setQuotesLive] = useState(false);
  useEffect(() => {
    if (source !== "live" || trending.length === 0) return;
    let cancelled = false;
    // One request for the whole row, not one per ticker: eight separate lookups
    // would be two full minutes of the app's five-a-minute request budget.
    void fetch(`/api/market/quotes?tickers=${trending.map((s) => s.ticker).join(",")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.quotes) return;
        setQuotes(d.quotes);
        setQuotesLive(d.source === "live");
      })
      .catch(() => {
        /* the reference prices stay, badged below */
      });
    return () => {
      cancelled = true;
    };
  }, [trending, source]);

  const trendingRows = useMemo(
    () => trending.map((s) => ({ ...s, ...(quotes[s.ticker] ?? {}) })),
    [trending, quotes],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">Markets</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Research stocks, funds, and bonds — look around freely, nothing here commits you to
            anything.
          </p>
        </div>
        <DataSourceBadge source={source} />
      </div>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            source === "live"
              ? "Search any US stock, ETF, or fund…"
              : "Search by ticker or company/fund name…"
          }
          className="w-full rounded-xl border border-border-strong bg-surface-raised py-2.5 pl-9 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
        />
        {loading && (
          <Loader2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-text-muted" />
        )}
      </div>

      <div role="tablist" className="inline-flex rounded-full border border-border-strong bg-surface p-0.5 text-sm">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-full px-4 py-1.5 font-medium transition-colors ${
              tab === t.key ? "bg-brand text-white" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!query && (
        <Card padded={false} className="overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3 md:px-5">
            <h2 className="text-sm font-semibold">Trending / most-viewed</h2>
            <span className="text-[11px] text-text-muted">
              {source !== "live"
                ? "Reference prices — no market-data key configured"
                : quotesLive
                  ? "Live prices"
                  : "Fetching live prices…"}
            </span>
          </div>
          <SecurityTable items={trendingRows} type={tab} />
        </Card>
      )}

      {query && (
        <Card padded={false} className="overflow-hidden">
          <div className="border-b border-border px-4 py-3 md:px-5">
            <h2 className="text-sm font-semibold">
              {loading ? "Searching…" : `${results.length} result${results.length === 1 ? "" : "s"}`}
            </h2>
          </div>
          <SecurityTable items={results} type={tab} />
        </Card>
      )}
    </div>
  );
}

function DataSourceBadge({ source }: { source: "live" | "sample" }) {
  const live = source === "live";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
        live
          ? "border-status-good/30 bg-status-good/10 text-status-good"
          : "border-border-strong bg-surface text-text-muted"
      }`}
      title={
        live
          ? "Live US market data via Polygon.io"
          : "Built-in sample data. Add POLYGON_API_KEY to .env.local for live data."
      }
    >
      <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-status-good" : "bg-text-muted"}`} />
      {live ? "Live data" : "Sample data"}
    </span>
  );
}

function SecurityTable({ items, type }: { items: SearchResult[]; type: SecurityType }) {
  if (items.length === 0) {
    return <p className="px-5 py-8 text-center text-sm text-text-muted">No matches.</p>;
  }
  return (
    <div className="divide-y divide-border">
      {items.map((s) => (
        <Link
          key={s.ticker}
          href={`/markets/${s.ticker}`}
          className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface md:px-5"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-primary">{s.ticker}</p>
            <p className="truncate text-xs text-text-muted">{s.name}</p>
          </div>
          <div className="flex shrink-0 items-center gap-6 text-right">
            {type === "bond" ? (
              <div className="hidden text-xs text-text-secondary sm:block">
                {s.yieldPct !== undefined ? `Yield ${formatPct(s.yieldPct, { digits: 2 })}` : ""}
              </div>
            ) : (
              <div className="hidden text-xs text-text-secondary sm:block">
                {s.marketCap ? `Cap ${formatCompactNumber(s.marketCap)}` : ""}
              </div>
            )}
            <span className="text-sm font-medium text-text-primary tabular-nums">
              {s.price !== undefined ? formatCurrency(s.price, { maxFractionDigits: 2 }) : "—"}
            </span>
            <span className="w-24">
              {s.changeDay !== undefined && s.changeDayPct !== undefined ? (
                <ChangeBadge dollarChange={s.changeDay} pctChange={s.changeDayPct} size="sm" />
              ) : null}
            </span>
          </div>
        </Link>
      ))}
    </div>
  );
}
