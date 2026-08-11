// Server-only Polygon.io client. Never import this into a client component —
// it reads POLYGON_API_KEY and must stay on the server (API routes only).
import "server-only";
import type { NewsItem, PricePoint, Security, SecurityType, Timeframe } from "@/lib/types";
import { noteRateLimited, scheduled } from "./rate-limit";
import { fetchUpstream } from "./fetch-upstream";

const BASE = "https://api.polygon.io";

/** Set when Polygon last refused a request for quota reasons, so routes can tell
 *  "this ticker doesn't exist" apart from "we're throttled right now". */
let lastRateLimitAt = 0;

export function recentlyRateLimited(withinMs = 90_000): boolean {
  return Date.now() - lastRateLimitAt < withinMs;
}

function apiKey(): string | undefined {
  return process.env.POLYGON_API_KEY?.trim() || undefined;
}

export function isLiveEnabled(): boolean {
  return Boolean(apiKey());
}

/**
 * Every Polygon call in this module is queued behind the SAME token bucket the
 * whole-market screener uses.
 *
 * This used to call fetch directly. Polygon's free tier allows a handful of
 * requests per minute across the entire key, so an unthrottled quote/history/news
 * burst raced the screener's queue, got a 429, and returned null — which callers
 * could only read as "no such ticker". The visible symptom was a hard 404 on any
 * security that wasn't in the bundled sample data.
 */
async function pgRaw<T>(path: string, params: Record<string, string | number>): Promise<T | null> {
  const key = apiKey();
  if (!key) return null;
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  try {
    const res = await fetchUpstream(url.toString(), {
      headers: { Authorization: `Bearer ${key}` },
      // Short server cache to soften rate limits without going stale.
      next: { revalidate: 60 },
    });
    if (!res) return null;
    if (res.status === 429) {
      lastRateLimitAt = Date.now();
      // Back the shared queue off rather than letting the next caller hit the same wall.
      noteRateLimited();
      return null;
    }
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

// In-process response cache, keyed by full request URL.
//
// This exists to protect the rate-limit budget, not just latency: a queued call
// consumes a token even when the underlying fetch would have been served from
// Next's HTTP cache. Since every security page re-requests the same SPY benchmark
// series, that alone was burning a large share of a four-per-minute budget on
// data the process already had.
const responseCache = new Map<string, { at: number; value: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();
const DEFAULT_TTL_MS = 60_000;

function cacheKey(path: string, params: Record<string, string | number>): string {
  const entries = Object.entries(params).sort(([a], [b]) => a.localeCompare(b));
  return path + "?" + entries.map(([k, v]) => `${k}=${v}`).join("&");
}

/**
 * How long a request-facing call will wait for a rate-limit slot before giving up.
 *
 * This used to be unbounded, which is what made the deployed app hang. With a
 * 4-per-minute budget and several widgets loading at once, a call could sit in the
 * queue for minutes; on one long-lived dev server that just felt slow, but on
 * serverless the platform killed the function first and the browser got no response
 * at all — an spinner that never resolved. Better to answer "no data yet" in a few
 * seconds and let the UI say so.
 */
const REQUEST_DEADLINE_MS = 8_000;

/**
 * Races a deadline, but deliberately does NOT cancel the underlying work: `p` keeps
 * running and still writes to `responseCache` when it lands, so the token we already
 * spent isn't wasted and the next request gets the value instantly.
 */
function withDeadline<T>(p: Promise<T | null>, ms: number): Promise<T | null> {
  return Promise.race([
    p,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

/** Everything in this module backs a screen the user is currently waiting on, so it
 *  takes priority over the background whole-market screen. */
function pg<T>(
  path: string,
  params: Record<string, string | number> = {},
  ttlMs = DEFAULT_TTL_MS,
): Promise<T | null> {
  const key = cacheKey(path, params);

  const hit = responseCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value as T | null);

  // Collapse concurrent identical requests: three widgets asking for the same
  // series on one page should cost one token, not three.
  const pending = inFlight.get(key);
  if (pending) return withDeadline(pending as Promise<T | null>, REQUEST_DEADLINE_MS);

  const p = scheduled(() => pgRaw<T>(path, params), { priority: "interactive" })
    .then((value) => {
      // Only cache successes; a null from a 429 must not be remembered as an answer.
      if (value !== null) responseCache.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, p);
  return withDeadline(p, REQUEST_DEADLINE_MS);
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

// NOTE: there is deliberately no batch-quotes helper here any more.
//
// `/v2/snapshot/locale/us/markets/stocks/tickers` is a real-time-snapshot endpoint
// that this Polygon plan is not entitled to — it answers 403 NOT_AUTHORIZED, and
// `pgRaw` maps every non-ok status to null, so callers read that as "no such ticker"
// and quietly substituted bundled sample prices. Portfolio holdings were being marked
// to market against those. Batch prices now come from Yahoo (`quotesFor` in
// provider.ts) or from the market universe, both of which this plan can actually
// reach. Use `pgPrevClose` if you need a single close from Polygon.

// ---------------------------------------------------------------------------
// History (aggregate bars) — normalized to PricePoint[], with SPY benchmark
// ---------------------------------------------------------------------------

const TF_RANGE: Record<Timeframe, { mult: number; span: string; days: number }> = {
  "1D": { mult: 5, span: "minute", days: 2 },
  "1W": { mult: 1, span: "hour", days: 8 },
  "1M": { mult: 1, span: "day", days: 35 },
  "1Y": { mult: 1, span: "day", days: 370 },
  "5Y": { mult: 1, span: "day", days: 365 * 5 },
  "10Y": { mult: 1, span: "week", days: 365 * 10 },
  // Requests back to 1990 so "all time" really means since listing. How far back
  // the data actually goes depends on the plan — the UI reports the true first
  // date returned rather than implying more history than exists.
  ALL: { mult: 1, span: "week", days: 365 * 36 },
};

/** The benchmark series is the same for every security on every page, so it is worth
 *  holding far longer than a per-ticker response. */
const BENCHMARK_TTL_MS = 15 * 60_000;

async function fetchBars(
  ticker: string,
  mult: number,
  span: string,
  from: Date,
  to: Date,
): Promise<Array<{ t: number; c: number }> | null> {
  const upper = ticker.toUpperCase();
  const data = await pg<{ results?: Array<{ t: number; c: number }> }>(
    `/v2/aggs/ticker/${upper}/range/${mult}/${span}/${ymd(from)}/${ymd(to)}`,
    { adjusted: "true", sort: "asc", limit: 50000 },
    upper === "SPY" ? BENCHMARK_TTL_MS : DEFAULT_TTL_MS,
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

export async function pgBuildSecurity(
  ticker: string,
  /** Long history from Yahoo, when the caller already has it. Passing it in both
   *  saves a request token and gets the security a series that predates the free
   *  tier's two-year horizon. */
  presetHistory?: PricePoint[] | null,
): Promise<Security | null> {
  // Deliberately NOT fetching the snapshot up front. On the free tier the snapshot
  // is delayed anyway, and `quoteFromHistory` derives the same price and daily move
  // from the history series we already need — so asking for both spent a third of a
  // minute's entire request budget to learn something we already knew. The snapshot
  // is only worth a token when history didn't come back at all.
  const [details, ownHistory] = await Promise.all([
    pgDetails(ticker),
    presetHistory?.length ? Promise.resolve(null) : pgDailyHistory(ticker, 3),
  ]);
  const history = presetHistory?.length ? presetHistory : ownHistory;
  const quote = history ? null : await pgQuote(ticker);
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
