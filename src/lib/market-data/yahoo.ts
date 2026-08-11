// Long-range price history from Yahoo Finance.
//
// Polygon is the app's live-quote and whole-market-screening provider, and on the
// free tier it allows five requests a minute for everything — which makes it the
// wrong tool for "show me twenty years of this stock". Yahoo's chart endpoint needs
// no key, imposes no comparable budget, and reaches back to a company's listing
// date: Coca-Cola returns quarterly closes from 1984.
//
// So the two providers split the job by what each is good at. Polygon: what a
// price is right now, and what the whole market did yesterday. Yahoo: what one
// security has done over years or decades.
//
// This is the same data the Python `yfinance` package wraps — that library is a
// client for this endpoint, so there's nothing to gain from adding a Python
// service to reach it from a TypeScript app.
import "server-only";
import type { PricePoint, Timeframe } from "@/lib/types";
import { cached } from "./cache";
import { fetchUpstream } from "./fetch-upstream";

/** Both hosts serve the same API. When one throttles, the other usually doesn't. */
const HOSTS = [
  "https://query1.finance.yahoo.com/v8/finance/chart",
  "https://query2.finance.yahoo.com/v8/finance/chart",
];
const DAY_MS = 86_400_000;

/**
 * A deliberately plain User-Agent, and nothing else.
 *
 * Counter-intuitively, sending a full browser header set — the exact Chrome UA
 * plus Accept-Language, Referer and Origin — gets a 429 from Yahoo every time,
 * while a bare `Mozilla/5.0` is served normally. Yahoo appears to check whether a
 * client claiming to be Chrome actually behaves like it, and Node's fetch does
 * not. Do not "improve" these headers; it breaks the endpoint.
 */
const HEADERS = { "User-Agent": "Mozilla/5.0" };

/**
 * The same security, spelled the way Yahoo spells it.
 *
 * Share classes are the whole reason this exists. Polygon — and therefore every
 * ticker this app hands around — writes Berkshire's B shares as `BRK.B`; Yahoo
 * writes them `BRK-B` and answers a flat 404 for the dotted form. That 404 was
 * indistinguishable from "no such ticker", so the holdings picker showed no price,
 * the share-count entry it gates was left disabled, and the security page fell
 * through to the market-data plan's rate-limited queue and span forever. It hits
 * every multi-class name — BRK.B, BF.B, LEN.B, HEI.A — which is a lot of the
 * companies a beginner has actually heard of.
 */
export function yahooSymbol(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/\./g, "-");
}

/**
 * Yahoo hands out a session cookie that unblocks the API when the plain path is
 * throttled. Cached for an hour rather than for the life of the process: a single
 * failed attempt at boot used to disable the cookie path permanently, which is
 * exactly when a long-running dev server needs it most.
 */
let sessionCookie: string | null = null;
let cookieFetchedAt = 0;
const COOKIE_TTL_MS = 60 * 60_000;

async function yahooCookie(): Promise<string | null> {
  if (sessionCookie && Date.now() - cookieFetchedAt < COOKIE_TTL_MS) return sessionCookie;
  cookieFetchedAt = Date.now();
  try {
    // Answers 404, and that is fine — the Set-Cookie header is the whole point.
    const res = await fetchUpstream("https://fc.yahoo.com", { headers: HEADERS, cache: "no-store" });
    const jar = res?.headers.getSetCookie?.() ?? [];
    sessionCookie = jar.length ? jar.map((c) => c.split(";")[0]).join("; ") : null;
  } catch {
    sessionCookie = null;
  }
  return sessionCookie;
}

interface ChartMeta {
  currency?: string;
  longName?: string;
  shortName?: string;
  symbol?: string;
  regularMarketPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
}

interface ChartResponse {
  chart?: {
    result?: Array<{
      meta?: ChartMeta;
      timestamp?: number[];
      indicators?: { quote?: Array<{ close?: Array<number | null> }> };
    }>;
    error?: { description?: string } | null;
  };
}

/**
 * What to ask for per timeframe, and how long the answer stays fresh. History that
 * ended years ago doesn't change, so the long ranges are cached for a week.
 *
 * `years: 0` means "since listing", expressed as an explicit epoch window rather
 * than `range=max`. That distinction matters: asked for `range=max&interval=1mo`,
 * Yahoo quietly downsamples to one point a QUARTER — Apple came back as 168 points
 * for 42 years. The same span requested as `period1=0` returns all 501 monthly
 * closes. `range` is kept only for the intraday frames, where a bare epoch window
 * would have to reason about market hours to pick the right session.
 */
const REQUESTS: Record<
  Timeframe,
  { range?: string; years?: number; interval: string; ttlMs: number }
> = {
  "1D": { range: "1d", interval: "5m", ttlMs: 5 * 60_000 },
  "1W": { range: "5d", interval: "30m", ttlMs: 30 * 60_000 },
  "1M": { range: "1mo", interval: "1d", ttlMs: 6 * 60 * 60_000 },
  "1Y": { years: 1, interval: "1d", ttlMs: 12 * 60 * 60_000 },
  "5Y": { years: 5, interval: "1d", ttlMs: 2 * DAY_MS },
  "10Y": { years: 10, interval: "1wk", ttlMs: 7 * DAY_MS },
  ALL: { years: 0, interval: "1mo", ttlMs: 7 * DAY_MS },
};

export interface YahooHistory {
  points: Array<{ date: string; value: number }>;
  name?: string;
  currency?: string;
}

/** The query half of a chart URL: an epoch window when `years` is set, else a range. */
function windowParams(spec: { range?: string; years?: number; interval: string }): string {
  if (spec.range) return `range=${spec.range}&interval=${spec.interval}`;
  const period2 = Math.floor(Date.now() / 1000);
  // 0 is the epoch, which Yahoo clamps to the security's first trade date.
  const period1 = spec.years ? period2 - Math.round(spec.years * 365.25 * 86_400) : 0;
  return `period1=${period1}&period2=${period2}&interval=${spec.interval}`;
}

function parseChart(data: ChartResponse): YahooHistory | null {
  const result = data.chart?.result?.[0];
  const stamps = result?.timestamp;
  const closes = result?.indicators?.quote?.[0]?.close;
  if (!stamps?.length || !closes?.length) return null;

  const points: Array<{ date: string; value: number }> = [];
  for (let i = 0; i < stamps.length; i++) {
    const close = closes[i];
    // Yahoo returns null for halted or untraded periods; carrying those through
    // would draw the line down to zero.
    if (close == null || !Number.isFinite(close)) continue;
    points.push({ date: new Date(stamps[i] * 1000).toISOString(), value: close });
  }
  if (points.length < 2) return null;

  return {
    points,
    name: result?.meta?.longName ?? result?.meta?.shortName,
    currency: result?.meta?.currency,
  };
}

/**
 * One chart request, tried against both Yahoo hosts and, if throttled, again with a
 * session cookie.
 *
 * Worth the extra attempts because of what failure costs: a null here drops the
 * caller through to the market-data plan's two-year window, so a single transient
 * 429 is the difference between "since 1984" and a chart that starts two years ago.
 */
async function fetchChart(ticker: string, query: string): Promise<YahooHistory | null> {
  const path = `${encodeURIComponent(yahooSymbol(ticker))}?${query}`;

  for (const host of HOSTS) {
    for (const withCookie of [false, true]) {
      const cookie = withCookie ? await yahooCookie() : null;
      if (withCookie && !cookie) continue;
      try {
        const res = await fetchUpstream(`${host}/${path}`, {
          headers: cookie ? { ...HEADERS, Cookie: cookie } : HEADERS,
          cache: "no-store",
        });
        if (!res) break;
        // A 429 is Yahoo's session check, not a real quota. Anything else that
        // isn't OK won't be fixed by a cookie, so move to the next host.
        if (res.status === 429) continue;
        if (!res.ok) break;
        const parsed = parseChart((await res.json()) as ChartResponse);
        if (parsed) return parsed;
        break;
      } catch {
        break;
      }
    }
  }
  return null;
}

/** Price history for one ticker over one timeframe, cached on disk. */
export async function yahooHistory(
  ticker: string,
  timeframe: Timeframe,
): Promise<YahooHistory | null> {
  const req = REQUESTS[timeframe] ?? REQUESTS["1Y"];
  const symbol = ticker.trim().toUpperCase();
  if (!symbol) return null;
  const res = await cached<YahooHistory>(
    `yahoo-${symbol}-${req.range ?? `${req.years}y`}-${req.interval}`,
    req.ttlMs,
    () => fetchChart(symbol, windowParams(req)),
  );
  return res?.value ?? null;
}

/**
 * A long daily series for the `Security.history` payload.
 *
 * This is the series every non-chart reading is taken from — the 52-week range, the
 * volatility estimate behind the projection card, and the chart itself until the
 * per-timeframe fetch lands. It used to come from the market-data plan's aggregate
 * bars, which on the free tier stop exactly two years back, so the whole app quietly
 * agreed that no stock existed before then.
 */
export async function yahooDailyHistory(
  ticker: string,
  years = 10,
): Promise<PricePoint[] | null> {
  const symbol = ticker.trim().toUpperCase();
  if (!symbol) return null;
  const res = await cached<YahooHistory>(
    `yahoo-${symbol}-daily-${years}y`,
    12 * 60 * 60_000,
    () => fetchChart(symbol, windowParams({ years, interval: "1d" })),
  );
  const points = res?.value?.points;
  if (!points || points.length < 2) return null;
  return points.map((p) => ({ date: p.date, value: p.value, benchmarkValue: p.value }));
}

/**
 * History for a security alongside a benchmark, aligned onto the security's dates.
 *
 * Alignment matters for the comparison chart: the two series come back on
 * different calendars (a stock that listed in 2019 has no 2015 points), and
 * plotting them un-aligned makes the benchmark look like it moved on days the
 * stock didn't exist.
 */
export async function yahooHistoryWithBenchmark(
  ticker: string,
  timeframe: Timeframe,
  benchmark = "SPY",
): Promise<PricePoint[] | null> {
  const [security, bench] = await Promise.all([
    yahooHistory(ticker, timeframe),
    yahooHistory(benchmark, timeframe),
  ]);
  if (!security) return null;

  const benchByTime = (bench?.points ?? []).map((p) => ({
    t: new Date(p.date).getTime(),
    v: p.value,
  }));

  // Walk both series once rather than searching the benchmark per point.
  let cursor = 0;
  let lastBench = benchByTime[0]?.v ?? 0;
  return security.points.map((p) => {
    const t = new Date(p.date).getTime();
    while (cursor < benchByTime.length && benchByTime[cursor].t <= t) {
      lastBench = benchByTime[cursor].v;
      cursor += 1;
    }
    return { date: p.date, value: p.value, benchmarkValue: lastBench };
  });
}

/** How far back the data actually goes, for a ticker's longest available range. */
export async function yahooEarliestDate(ticker: string): Promise<string | null> {
  const history = await yahooHistory(ticker, "ALL");
  return history?.points[0]?.date ?? null;
}

export interface YahooQuote {
  ticker: string;
  name?: string;
  price: number;
  changeDay: number;
  changeDayPct: number;
}

/**
 * Today's price for one ticker — one unkeyed request, cached for a minute.
 *
 * This exists because "what is this worth right now" is a question the app asks in
 * places where waiting is not acceptable. Answering it through the market-data
 * plan means queueing behind a five-a-minute budget shared with whole-market
 * screening, which can take a minute or simply time out; the holdings picker in
 * onboarding then had no price, so it couldn't offer to take a share count, and
 * the user was left entering dollar values by hand.
 *
 * The chart endpoint's `meta` block carries the live price and the previous close
 * outright, so no series parsing is needed — and it's the same endpoint (and cookie
 * handling) the history functions already rely on.
 */
export async function yahooQuote(ticker: string): Promise<YahooQuote | null> {
  const symbol = ticker.trim().toUpperCase();
  if (!symbol) return null;

  const res = await cached<YahooQuote>(`yahoo-quote-${symbol}`, 60_000, async () => {
    // The narrowest window the endpoint serves: we want `meta`, not the series.
    const raw = await fetchChartMeta(symbol);
    const price = Number(raw?.regularMarketPrice);
    if (!Number.isFinite(price) || price <= 0) return null;

    const prev = Number(raw?.chartPreviousClose ?? raw?.previousClose);
    const changeDay = Number.isFinite(prev) && prev > 0 ? price - prev : 0;
    return {
      ticker: symbol,
      name: raw?.longName ?? raw?.shortName,
      price,
      changeDay,
      changeDayPct: Number.isFinite(prev) && prev > 0 ? (changeDay / prev) * 100 : 0,
    };
  });

  return res?.value ?? null;
}

/** The `meta` block alone, tried across both hosts and the cookie path. */
async function fetchChartMeta(ticker: string): Promise<ChartMeta | null> {
  const path = `${encodeURIComponent(yahooSymbol(ticker))}?range=1d&interval=1d`;
  for (const host of HOSTS) {
    for (const withCookie of [false, true]) {
      const cookie = withCookie ? await yahooCookie() : null;
      if (withCookie && !cookie) continue;
      try {
        const res = await fetchUpstream(`${host}/${path}`, {
          headers: cookie ? { ...HEADERS, Cookie: cookie } : HEADERS,
          cache: "no-store",
        });
        if (!res) break;
        if (res.status === 429) continue;
        if (!res.ok) break;
        const data = (await res.json()) as ChartResponse;
        const meta = data.chart?.result?.[0]?.meta;
        if (meta?.regularMarketPrice) return meta;
        break;
      } catch {
        break;
      }
    }
  }
  return null;
}
