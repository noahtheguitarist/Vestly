// Server-only Polygon.io client. Never import this into a client component —
// it reads POLYGON_API_KEY and must stay on the server (API routes only).
import "server-only";
import type { NewsItem, PricePoint, Security, SecurityType, Timeframe } from "@/lib/types";

const BASE = "https://api.polygon.io";

function apiKey(): string | undefined {
  return process.env.POLYGON_API_KEY?.trim() || undefined;
}

export function isLiveEnabled(): boolean {
  return Boolean(apiKey());
}

async function pg<T>(path: string, params: Record<string, string | number> = {}): Promise<T | null> {
  const key = apiKey();
  if (!key) return null;
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${key}` },
      // Short server cache to soften rate limits without going stale.
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function mapType(polygonType?: string): SecurityType {
  const funds = ["ETF", "ETV", "ETN", "ETS", "FUND"];
  if (polygonType && funds.includes(polygonType.toUpperCase())) return "fund";
  return "stock";
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface LiveSearchResult {
  ticker: string;
  name: string;
  type: SecurityType;
}

export async function pgSearch(query: string, limit = 20): Promise<LiveSearchResult[] | null> {
  const data = await pg<{ results?: Array<{ ticker: string; name?: string; type?: string }> }>(
    "/v3/reference/tickers",
    { search: query, market: "stocks", active: "true", limit },
  );
  if (!data?.results) return null;
  return data.results.map((r) => ({
    ticker: r.ticker,
    name: r.name ?? r.ticker,
    type: mapType(r.type),
  }));
}

// ---------------------------------------------------------------------------
// Quote (snapshot)
// ---------------------------------------------------------------------------

interface Quote {
  price: number;
  changeDay: number;
  changeDayPct: number;
  volume?: number;
}

export async function pgQuote(ticker: string): Promise<Quote | null> {
  const data = await pg<{
    ticker?: {
      lastTrade?: { p?: number };
      day?: { c?: number; v?: number };
      prevDay?: { c?: number; v?: number };
      todaysChange?: number;
      todaysChangePerc?: number;
    };
  }>(`/v2/snapshot/locale/us/markets/stocks/tickers/${ticker.toUpperCase()}`);
  const t = data?.ticker;
  if (!t) return null;
  const price = t.lastTrade?.p ?? t.day?.c ?? t.prevDay?.c ?? 0;
  if (!price) return null;
  return {
    price,
    changeDay: t.todaysChange ?? 0,
    changeDayPct: t.todaysChangePerc ?? 0,
    volume: t.day?.v ?? t.prevDay?.v,
  };
}

/** Recent intraday 5-minute OHLC candles for the day-trading engine (data feed layer). */
export async function pgIntraday(
  ticker: string,
): Promise<Array<{ t: number; o: number; h: number; l: number; c: number }> | null> {
  const to = new Date();
  const from = new Date(Date.now() - 7 * 86_400_000);
  const data = await pg<{ results?: Array<{ t: number; o: number; h: number; l: number; c: number }> }>(
    `/v2/aggs/ticker/${ticker.toUpperCase()}/range/5/minute/${ymd(from)}/${ymd(to)}`,
    { adjusted: "true", sort: "asc", limit: 5000 },
  );
  return data?.results?.length
    ? data.results.map((r) => ({ t: r.t, o: r.o, h: r.h, l: r.l, c: r.c }))
    : null;
}

/** Previous close via the aggregates endpoint — works on plans without real-time snapshots. */
export async function pgPrevClose(ticker: string): Promise<number | null> {
  const data = await pg<{ results?: Array<{ c?: number }> }>(
    `/v2/aggs/ticker/${ticker.toUpperCase()}/prev`,
    { adjusted: "true" },
  );
  return data?.results?.[0]?.c ?? null;
}

/** Batch quotes for many tickers in a single request (used to enrich search results). */
export async function pgQuotesMany(tickers: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (tickers.length === 0) return out;
  const data = await pg<{
    tickers?: Array<{
      ticker?: string;
      lastTrade?: { p?: number };
      day?: { c?: number; v?: number };
      prevDay?: { c?: number; v?: number };
      todaysChange?: number;
      todaysChangePerc?: number;
    }>;
  }>("/v2/snapshot/locale/us/markets/stocks/tickers", { tickers: tickers.join(",") });
  data?.tickers?.forEach((t) => {
    if (!t.ticker) return;
    const price = t.lastTrade?.p ?? t.day?.c ?? t.prevDay?.c ?? 0;
    if (!price) return;
    out.set(t.ticker.toUpperCase(), {
      price,
      changeDay: t.todaysChange ?? 0,
      changeDayPct: t.todaysChangePerc ?? 0,
      volume: t.day?.v ?? t.prevDay?.v,
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// History (aggregate bars) — normalized to PricePoint[], with SPY benchmark
// ---------------------------------------------------------------------------

const TF_RANGE: Record<Timeframe, { mult: number; span: string; days: number }> = {
  "1D": { mult: 5, span: "minute", days: 2 },
  "1W": { mult: 1, span: "hour", days: 8 },
  "1M": { mult: 1, span: "day", days: 35 },
  "1Y": { mult: 1, span: "day", days: 370 },
  ALL: { mult: 1, span: "week", days: 365 * 10 },
};

async function fetchBars(
  ticker: string,
  mult: number,
  span: string,
  from: Date,
  to: Date,
): Promise<Array<{ t: number; c: number }> | null> {
  const data = await pg<{ results?: Array<{ t: number; c: number }> }>(
    `/v2/aggs/ticker/${ticker.toUpperCase()}/range/${mult}/${span}/${ymd(from)}/${ymd(to)}`,
    { adjusted: "true", sort: "asc", limit: 50000 },
  );
  return data?.results?.length ? data.results.map((r) => ({ t: r.t, c: r.c })) : null;
}

/** Bars for a single timeframe, with an SPY line normalized to start at the security's first value. */
export async function pgHistory(ticker: string, timeframe: Timeframe): Promise<PricePoint[] | null> {
  const cfg = TF_RANGE[timeframe];
  const to = new Date();
  const from = new Date(Date.now() - cfg.days * 86_400_000);
  const [bars, spy] = await Promise.all([
    fetchBars(ticker, cfg.mult, cfg.span, from, to),
    fetchBars("SPY", cfg.mult, cfg.span, from, to),
  ]);
  if (!bars) return null;
  return normalizeWithBenchmark(bars, spy);
}

/** Multi-year daily series used as Security.history (the app slices it per timeframe). */
export async function pgDailyHistory(ticker: string, years = 3): Promise<PricePoint[] | null> {
  const to = new Date();
  const from = new Date(Date.now() - years * 365 * 86_400_000);
  const [bars, spy] = await Promise.all([
    fetchBars(ticker, 1, "day", from, to),
    fetchBars("SPY", 1, "day", from, to),
  ]);
  if (!bars) return null;
  return normalizeWithBenchmark(bars, spy);
}

/** Derive a quote (price + last daily move) from a history series — used when the
 *  real-time snapshot endpoint isn't available on the current Polygon plan. */
export function quoteFromHistory(
  history: PricePoint[] | null,
): { price: number; changeDay: number; changeDayPct: number } | null {
  if (!history || history.length === 0) return null;
  const last = history[history.length - 1].value;
  const prev = history.length > 1 ? history[history.length - 2].value : last;
  const changeDay = last - prev;
  const changeDayPct = prev ? (changeDay / prev) * 100 : 0;
  return { price: last, changeDay, changeDayPct };
}

function normalizeWithBenchmark(
  bars: Array<{ t: number; c: number }>,
  spy: Array<{ t: number; c: number }> | null,
): PricePoint[] {
  const spyByDay = new Map<string, number>();
  spy?.forEach((b) => spyByDay.set(ymd(new Date(b.t)), b.c));
  const firstSpy = spy?.[0]?.c;
  const firstVal = bars[0].c;
  return bars.map((b) => {
    const iso = new Date(b.t).toISOString();
    let benchmarkValue = b.c;
    const spyC = spyByDay.get(ymd(new Date(b.t)));
    if (spyC && firstSpy && firstVal) {
      benchmarkValue = (spyC / firstSpy) * firstVal;
    }
    return { date: iso, value: b.c, benchmarkValue };
  });
}

// ---------------------------------------------------------------------------
// Details & news
// ---------------------------------------------------------------------------

export async function pgDetails(
  ticker: string,
): Promise<{ name?: string; description?: string; marketCap?: number; type?: SecurityType } | null> {
  const data = await pg<{
    results?: { name?: string; description?: string; market_cap?: number; type?: string };
  }>(`/v3/reference/tickers/${ticker.toUpperCase()}`);
  const r = data?.results;
  if (!r) return null;
  return { name: r.name, description: r.description, marketCap: r.market_cap, type: mapType(r.type) };
}

export async function pgNews(ticker: string, limit = 8): Promise<NewsItem[] | null> {
  const data = await pg<{
    results?: Array<{
      id?: string;
      title?: string;
      description?: string;
      published_utc?: string;
      article_url?: string;
      publisher?: { name?: string };
    }>;
  }>("/v2/reference/news", { ticker: ticker.toUpperCase(), limit });
  if (!data?.results) return null;
  return data.results.map((r, i) => ({
    id: r.id ?? `pgnews-${ticker}-${i}`,
    ticker: ticker.toUpperCase(),
    headline: r.title ?? "Market update",
    summary: r.description ?? "",
    date: r.published_utc ?? new Date().toISOString(),
    source: r.publisher?.name ?? "News",
    url: r.article_url,
  }));
}

// ---------------------------------------------------------------------------
// Compose a full Security from live parts (AI-authored fields left empty)
// ---------------------------------------------------------------------------

export async function pgBuildSecurity(ticker: string): Promise<Security | null> {
  const [quote, details, history] = await Promise.all([
    pgQuote(ticker),
    pgDetails(ticker),
    pgDailyHistory(ticker, 3),
  ]);
  if (!quote && !history) return null;

  const derived = quoteFromHistory(history);
  const price = quote?.price ?? derived?.price ?? 0;
  if (!price) return null;
  const changeDay = quote?.changeDay ?? derived?.changeDay ?? 0;
  const changeDayPct = quote?.changeDayPct ?? derived?.changeDayPct ?? 0;

  const yearSlice = history?.slice(-252) ?? [];
  const values = yearSlice.map((p) => p.value);
  const week52Low = values.length ? Math.min(...values) : undefined;
  const week52High = values.length ? Math.max(...values) : undefined;

  return {
    ticker: ticker.toUpperCase(),
    name: details?.name ?? ticker.toUpperCase(),
    type: details?.type ?? "stock",
    price,
    changeDay,
    changeDayPct,
    description: details?.description ?? "",
    thesis: "",
    catalystsUp: [],
    catalystsDown: [],
    historicalAnnualReturnPct: 0,
    benchmark: "S&P 500",
    marketCap: details?.marketCap,
    volume: quote?.volume,
    week52Low,
    week52High,
    history: history ?? [],
  };
}
