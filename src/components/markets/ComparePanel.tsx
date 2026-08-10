"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { Loader2, Plus, Search, X } from "lucide-react";
import { TimeframeToggle } from "@/components/charts/TimeframeToggle";
import { formatDate } from "@/lib/format";
import type { Timeframe } from "@/lib/types";

interface SeriesPoint {
  date: string;
  value: number;
  pct: number;
}

interface Series {
  ticker: string;
  color: string;
  points: SeriesPoint[];
  changePct: number;
  firstDate: string | null;
  source: string;
}

const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-5)", "var(--series-7)"];

/**
 * Compares any securities on the same axes. Everything is plotted as percent change
 * from the start of the window rather than raw price — a $600 stock and a $30 ETF
 * are otherwise impossible to read against each other.
 */
export function ComparePanel({ baseTicker }: { baseTicker: string }) {
  const [timeframe, setTimeframe] = useState<Timeframe>("1Y");
  const [tickers, setTickers] = useState<string[]>([baseTicker.toUpperCase(), "SPY"]);
  const [series, setSeries] = useState<Series[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<{ ticker: string; name: string }>>([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const loaded = await Promise.all(
      tickers.map(async (t, i) => {
        try {
          const r = await fetch(`/api/market/history?ticker=${encodeURIComponent(t)}&tf=${timeframe}`);
          if (!r.ok) return null;
          const d = await r.json();
          return {
            ticker: t,
            color: COLORS[i % COLORS.length],
            points: d.series as SeriesPoint[],
            changePct: d.changePct as number,
            firstDate: d.firstDate as string | null,
            source: d.source as string,
          };
        } catch {
          return null;
        }
      }),
    );
    setSeries(loaded.filter((s): s is Series => s !== null));
    setLoading(false);
  }, [tickers, timeframe]);

  useEffect(() => {
    void load();
  }, [load]);

  // Ticker search for adding a comparison.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      fetch(`/api/market/search?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled) setResults((d.results ?? []).slice(0, 6));
        })
        .catch(() => {});
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function addTicker(t: string) {
    const up = t.toUpperCase();
    setQuery("");
    setOpen(false);
    setTickers((prev) => (prev.includes(up) || prev.length >= 4 ? prev : [...prev, up]));
  }

  function removeTicker(t: string) {
    // The security being viewed always stays on the chart.
    if (t === baseTicker.toUpperCase()) return;
    setTickers((prev) => prev.filter((x) => x !== t));
  }

  // Merge every series onto a shared date axis.
  const merged = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string>>();
    for (const s of series) {
      for (const p of s.points) {
        const key = p.date.slice(0, 10);
        const row = byDate.get(key) ?? { date: key };
        row[s.ticker] = p.pct;
        byDate.set(key, row);
      }
    }
    return [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }, [series]);

  const earliest = series.reduce<string | null>(
    (acc, s) => (s.firstDate && (!acc || s.firstDate < acc) ? s.firstDate : acc),
    null,
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {series.map((s) => (
            <span
              key={s.ticker}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface px-2.5 py-1 text-xs"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="font-semibold text-text-primary">{s.ticker}</span>
              <span
                className={`tabular-nums ${s.changePct >= 0 ? "text-status-good" : "text-status-critical"}`}
              >
                {s.changePct >= 0 ? "+" : ""}
                {s.changePct.toFixed(1)}%
              </span>
              {s.ticker !== baseTicker.toUpperCase() && (
                <button
                  onClick={() => removeTicker(s.ticker)}
                  aria-label={`Remove ${s.ticker}`}
                  className="text-text-muted hover:text-status-critical"
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ))}

          {tickers.length < 4 && (
            <div ref={boxRef} className="relative">
              <button
                onClick={() => setOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-border-strong px-2.5 py-1 text-xs font-medium text-text-secondary hover:border-brand hover:text-brand"
              >
                <Plus size={12} /> Compare
              </button>
              {open && (
                <div className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-border-strong bg-surface-raised p-2 shadow-xl">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
                    <input
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Any US stock or ETF…"
                      className="w-full rounded-lg border border-border-strong bg-surface py-1.5 pl-7 pr-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand/40"
                    />
                  </div>
                  <div className="mt-1 max-h-52 overflow-y-auto">
                    {results.map((r) => (
                      <button
                        key={r.ticker}
                        onClick={() => addTicker(r.ticker)}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface"
                      >
                        <span className="font-semibold text-text-primary">{r.ticker}</span>
                        <span className="truncate text-text-muted">{r.name}</span>
                      </button>
                    ))}
                    {query.trim() && results.length === 0 && (
                      <p className="px-2 py-2 text-xs text-text-muted">No matches.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <TimeframeToggle value={timeframe} onChange={setTimeframe} />
      </div>

      <div className="viz-root h-[280px]">
        {loading && merged.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-text-muted">
            <Loader2 size={15} className="animate-spin" /> Loading history…
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={merged} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                tickFormatter={(d: string) =>
                  formatDate(d, { month: "short", year: timeframe === "1Y" || timeframe === "5Y" || timeframe === "ALL" ? "2-digit" : undefined, day: timeframe === "1M" || timeframe === "1W" ? "numeric" : undefined })
                }
                minTickGap={40}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                tickFormatter={(v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(0)}%`}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <ReferenceLine y={0} stroke="var(--border-strong)" />
              <Tooltip content={<CompareTooltip />} />
              {series.map((s) => (
                <Line
                  key={s.ticker}
                  type="monotone"
                  dataKey={s.ticker}
                  stroke={s.color}
                  strokeWidth={1.8}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <p className="mt-2 text-[11px] text-text-muted">
        Percent change from the start of the window, so holdings at different prices can be compared
        directly.
        {earliest && (timeframe === "ALL" || timeframe === "5Y") && (
          <>
            {" "}
            Data begins {formatDate(earliest, { month: "long", year: "numeric" })} — the current market-data
            plan holds about two years of history, so &quot;all time&quot; shows everything available rather
            than reaching back to listing.
          </>
        )}
      </p>
    </div>
  );
}

function CompareTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-text-primary">
        {label ? formatDate(label, { month: "short", day: "numeric", year: "numeric" }) : ""}
      </p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5" style={{ color: p.color }}>
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
            {p.name}
          </span>
          <span className="tabular-nums text-text-secondary">
            {p.value >= 0 ? "+" : ""}
            {p.value?.toFixed(1)}%
          </span>
        </p>
      ))}
    </div>
  );
}
