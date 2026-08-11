// Server-only market-data facade. Prefers live Polygon data when a key is set,
// and transparently falls back to the built-in sample data otherwise. API routes
// call this; client components call the API routes.
import "server-only";
import type { NewsItem, PricePoint, Security, SecurityType } from "@/lib/types";
import {
  SECURITIES,
  getSecurity as getMockSecurity,
  NEWS as MOCK_NEWS,
} from "@/lib/mock-data";
import {
  isLiveEnabled,
  pgSearch,
  pgQuote,
  pgDailyHistory,
  pgBuildSecurity,
  pgNews,
  pgDetails,
  pgPrevClose,
  pgIntraday,
  quoteFromHistory,
} from "./polygon";
import { estimatedWaitMs } from "./rate-limit";
import { marketUniverse } from "./universe";
import { yahooDailyHistory, yahooQuote } from "./yahoo";

export type DataSource = "live" | "sample";

export function getDataSource(): DataSource {
  return isLiveEnabled() ? "live" : "sample";
}

export interface SearchResult {
  ticker: string;
  name: string;
  type: SecurityType;
  price?: number;
  changeDay?: number;
  changeDayPct?: number;
  marketCap?: number;
  yieldPct?: number;
}

function mockSearch(query: string, type?: SecurityType): SearchResult[] {
  const q = query.trim().toLowerCase();
  return SECURITIES.filter((s) => (type ? s.type === type : true))
    .filter((s) => !q || s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
    .map((s) => ({
      ticker: s.ticker,
      name: s.name,
      type: s.type,
      price: s.price,
      changeDay: s.changeDay,
      changeDayPct: s.changeDayPct,
      marketCap: s.marketCap,
      yieldPct: s.yieldPct,
    }));
}

export interface QuotesResponse {
  source: DataSource;
  quotes: Record<string, { price: number; changeDay: number; changeDayPct: number }>;
}

/** Live prices for a list of tickers, in one request. Falls back to the sample
 *  reference prices for anything the live snapshot didn't cover. */
export async function quotesFor(tickers: string[]): Promise<QuotesResponse> {
  const quotes: QuotesResponse["quotes"] = {};
  let live = false;

  // Yahoo, not Polygon. Polygon's batch-snapshot endpoint needs a plan entitlement
  // this key doesn't have — it answers 403 NOT_AUTHORIZED, which `pgRaw` turns into
  // a null, which looked exactly like "no data" and silently dropped every holding
  // onto the bundled sample price. Marking a portfolio to market against fake prices
  // is worse than showing nothing, and it was wrong by ~25% on AAPL alone.
  //
  // Yahoo has no per-key budget, so this is a handful of parallel requests rather
  // than one batched call. Chunked to stay polite, and to keep the whole thing well
  // inside a serverless request even if a few hang.
  const CHUNK = 8;
  for (let i = 0; i < tickers.length; i += CHUNK) {
    const chunk = tickers.slice(i, i + CHUNK);
    const settled = await Promise.all(
      chunk.map(async (ticker) => {
        try {
          return { ticker, quote: await yahooQuote(ticker) };
        } catch {
          return { ticker, quote: null };
        }
      }),
    );
    for (const { ticker, quote } of settled) {
      if (!quote?.price) continue;
      live = true;
      quotes[ticker] = {
        price: quote.price,
        changeDay: quote.changeDay,
        changeDayPct: quote.changeDayPct,
      };
    }
  }

  // Anything Yahoo didn't cover: the previous close from the market universe we
  // already have in memory, which is real data and costs no request at all.
  const missing = tickers.filter((t) => !quotes[t]);
  if (missing.length > 0 && isLiveEnabled()) {
    const universe = await marketUniverse();
    if (universe) {
      const byTicker = new Map(universe.rows.map((r) => [r.ticker, r]));
      for (const ticker of missing) {
        const row = byTicker.get(ticker);
        if (!row?.price) continue;
        live = true;
        const prevClose = row.price - (row.price * row.gapPct) / 100;
        quotes[ticker] = {
          price: row.price,
          changeDay: row.price - prevClose,
          changeDayPct: prevClose > 0 ? ((row.price - prevClose) / prevClose) * 100 : 0,
        };
      }
    }
  }

  for (const ticker of tickers) {
    if (quotes[ticker]) continue;
    const mock = getMockSecurity(ticker);
    if (mock) {
      quotes[ticker] = {
        price: mock.price,
        changeDay: mock.changeDay,
        changeDayPct: mock.changeDayPct,
      };
    }
  }

  return { source: live ? "live" : "sample", quotes };
}

/**
 * Prices to decorate search results with. An empty map means "no prices this time",
 * never "no results".
 *
 * This used to call Polygon's batch snapshot, which this plan is not entitled to —
 * so it burned a rate-limit token to reliably get back nothing. The market universe
 * is already in memory and already has a close for every liquid ticker, so it costs
 * no request at all.
 */
async function quotesOrNothing(tickers: string[]): Promise<Map<string, { price: number }>> {
  const out = new Map<string, { price: number }>();
  if (tickers.length === 0) return out;
  const universe = await marketUniverse();
  if (!universe) return out;
  const wanted = new Set(tickers.map((t) => t.toUpperCase()));
  for (const row of universe.rows) {
    if (wanted.has(row.ticker) && row.price) out.set(row.ticker, { price: row.price });
  }
  return out;
}

export async function searchSecurities(
  query: string,
  type?: SecurityType,
): Promise<{ source: DataSource; results: SearchResult[] }> {
  if (isLiveEnabled() && query.trim()) {
    // Polygon's stocks universe covers stocks + ETFs/funds; bonds stay on sample data.
    const live = await pgSearch(query, 25);
    if (live) {
      const filtered = type ? live.filter((r) => r.type === type) : live;
      const top = filtered.slice(0, 20);
      // Prices are a bonus, not the point: someone typing "VOO" wants to see VOO in
      // the list, now. On a 5-call/minute budget the snapshot call can sit in the
      // queue for a minute or more, and waiting on it made the search box look
      // broken. Callers that need a price fetch it for the ONE ticker chosen.
      const quotes = await quotesOrNothing(top.map((r) => r.ticker));
      const results: SearchResult[] = top.map((r) => {
        const q = quotes.get(r.ticker.toUpperCase());
        return {
          ticker: r.ticker,
          name: r.name,
          type: r.type,
          price: q?.price,
        };
      });
      // Bonds aren't in Polygon's stock universe — blend in sample bond matches.
      if (!type || type === "bond") {
        const bonds = mockSearch(query, "bond");
        results.push(...bonds);
      }
      return { source: "live", results };
    }

    // Polygon's search didn't answer in time (rate-limited, or the key is throttled).
    // Fall back to the market universe rather than the ~30-name bundled sample list:
    // it is already in memory, covers every liquid US ticker with real names and
    // prices, and needs no request at all. Typing "brk" returning "No matches" on a
    // whole-market product is a worse failure than a slightly stale price.
    const local = await searchUniverse(query, type);
    if (local.length > 0) return { source: "live", results: local };
  }
  return { source: "sample", results: mockSearch(query, type) };
}

/** Ticker/name search over the in-memory market universe. */
async function searchUniverse(query: string, type?: SecurityType): Promise<SearchResult[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const universe = await marketUniverse();
  if (!universe) return [];

  const scored: Array<{ row: (typeof universe.rows)[number]; rank: number }> = [];
  for (const row of universe.rows) {
    if (type && row.type !== type) continue;
    const ticker = row.ticker.toLowerCase();
    const name = row.name.toLowerCase();
    // Exact ticker beats prefix beats name match, so "brk" surfaces BRK.B, not
    // whatever alphabetically-earlier company happens to contain "brk".
    let rank: number;
    if (ticker === q) rank = 0;
    else if (ticker.startsWith(q)) rank = 1;
    else if (name.startsWith(q)) rank = 2;
    else if (name.includes(q)) rank = 3;
    else continue;
    scored.push({ row, rank });
  }

  // Within a rank, the most liquid names are the ones people mean.
  scored.sort((a, b) => a.rank - b.rank || b.row.dollarVolume - a.row.dollarVolume);

  return scored.slice(0, 20).map(({ row }) => ({
    ticker: row.ticker,
    name: row.name,
    type: row.type,
    price: row.price,
  }));
}

function mergeLive(base: Security, quote: Awaited<ReturnType<typeof pgQuote>>, history: PricePoint[] | null): Security {
  return {
    ...base,
    price: quote?.price ?? base.price,
    changeDay: quote?.changeDay ?? base.changeDay,
    changeDayPct: quote?.changeDayPct ?? base.changeDayPct,
    volume: quote?.volume ?? base.volume,
    history: history && history.length > 1 ? history : base.history,
  };
}

/**
 * A decade of daily closes, from Yahoo where possible.
 *
 * Yahoo is asked first for every security, not just as a fallback. The market-data
 * plan's aggregate bars stop two years back, and that ceiling used to reach every
 * screen that reads `Security.history` — the 52-week range, the projection card's
 * volatility, and the chart itself before its own fetch resolves. Yahoo needs no key,
 * isn't on the shared five-a-minute budget, and returns the security's whole life.
 */
async function longHistory(ticker: string): Promise<PricePoint[] | null> {
  const yahoo = await yahooDailyHistory(ticker, 10);
  if (yahoo && yahoo.length > 1) return yahoo;
  if (!isLiveEnabled()) return null;
  return pgDailyHistory(ticker, 3);
}

export async function resolveSecurity(
  ticker: string,
): Promise<{ source: DataSource; security: Security } | null> {
  const mock = getMockSecurity(ticker);

  if (isLiveEnabled()) {
    if (mock) {
      // Curated sample tickers keep their AI narrative but get live numbers layered on.
      const [quote, history] = await Promise.all([pgQuote(ticker), longHistory(ticker)]);
      if (quote || history) {
        // Fall back to history-derived price/change when the real-time snapshot is gated.
        const effQuote = quote ?? quoteFromHistory(history);
        return { source: "live", security: mergeLive(mock, effQuote, history) };
      }
      return { source: "sample", security: mock };
    }
    // Any other US ticker — built from live data, with Yahoo supplying the history.
    const history = await longHistory(ticker);
    const live = await pgBuildSecurity(ticker, history);
    if (live) return { source: "live", security: live };
  }

  // No market-data key: Yahoo alone still covers any real US ticker, so an unknown
  // symbol resolves to real history rather than to nothing.
  if (!isLiveEnabled() && !mock) {
    const history = await longHistory(ticker);
    const derived = quoteFromHistory(history);
    if (history && derived) {
      const yearSlice = history.slice(-252).map((p) => p.value);
      return {
        source: "live",
        security: {
          ticker: ticker.toUpperCase(),
          name: ticker.toUpperCase(),
          type: "stock",
          price: derived.price,
          changeDay: derived.changeDay,
          changeDayPct: derived.changeDayPct,
          description: "",
          thesis: "",
          catalystsUp: [],
          catalystsDown: [],
          historicalAnnualReturnPct: 0,
          benchmark: "S&P 500",
          week52Low: yearSlice.length ? Math.min(...yearSlice) : undefined,
          week52High: yearSlice.length ? Math.max(...yearSlice) : undefined,
          history,
        },
      };
    }
  }

  if (mock) return { source: "sample", security: mock };
  return null;
}

export interface TickerPrice {
  ticker: string;
  name?: string;
  price: number;
  changeDay: number;
  changeDayPct: number;
  source: DataSource;
}

/**
 * What one share costs right now, as cheaply as it can be answered.
 *
 * Yahoo is asked FIRST, not as a fallback. It needs no key and isn't on the
 * market-data plan's five-a-minute budget, so it answers in a few hundred
 * milliseconds while that budget is busy screening the whole market. The plan is
 * consulted only when Yahoo has nothing and a token happens to be free — a price
 * is worth one call, never worth making the user wait a minute in a queue.
 */
export async function priceFor(ticker: string): Promise<TickerPrice | null> {
  const symbol = ticker.trim().toUpperCase();
  if (!symbol) return null;

  const yahoo = await yahooQuote(symbol);
  if (yahoo) {
    return {
      ticker: symbol,
      name: yahoo.name,
      price: yahoo.price,
      changeDay: yahoo.changeDay,
      changeDayPct: yahoo.changeDayPct,
      source: "live",
    };
  }

  if (isLiveEnabled() && estimatedWaitMs() < 1_200) {
    const q = await pgQuote(symbol);
    if (q?.price) {
      return {
        ticker: symbol,
        name: getMockSecurity(symbol)?.name,
        price: q.price,
        changeDay: q.changeDay,
        changeDayPct: q.changeDayPct,
        source: "live",
      };
    }
  }

  const mock = getMockSecurity(symbol);
  if (mock) {
    return {
      ticker: mock.ticker,
      name: mock.name,
      price: mock.price,
      changeDay: mock.changeDay,
      changeDayPct: mock.changeDayPct,
      source: "sample",
    };
  }
  return null;
}

/** A single live price for a ticker (previous close) — one call, or null. */
export async function livePrice(ticker: string): Promise<number | null> {
  if (isLiveEnabled()) {
    const prev = await pgPrevClose(ticker);
    if (prev) return prev;
  }
  return getMockSecurity(ticker)?.price ?? null;
}

/** Lightweight name + price + type for a ticker (for recommendations). Live when possible,
 *  curated sample data otherwise. Cheaper than resolveSecurity — no history. */
export async function quickSecurity(
  ticker: string,
): Promise<{ ticker: string; name: string; type: SecurityType; price: number } | null> {
  const mock = getMockSecurity(ticker);
  if (isLiveEnabled()) {
    const [details, prev] = await Promise.all([pgDetails(ticker), pgPrevClose(ticker)]);
    const price = prev ?? mock?.price ?? 0;
    if (price) {
      return {
        ticker: ticker.toUpperCase(),
        name: details?.name ?? mock?.name ?? ticker.toUpperCase(),
        type: details?.type ?? mock?.type ?? "stock",
        price,
      };
    }
  }
  if (mock) return { ticker: mock.ticker, name: mock.name, type: mock.type, price: mock.price };
  return null;
}

/** Intraday bars for the day-trading engine. Live 5-min bars when available; otherwise a
 *  synthetic random-walk series (clearly a sample) so the trading sandbox always works. */
export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export async function getIntraday(ticker: string): Promise<{ source: DataSource; bars: Candle[] }> {
  if (isLiveEnabled()) {
    const bars = await pgIntraday(ticker);
    if (bars && bars.length > 30) return { source: "live", bars };
  }
  // Synthetic OHLC random walk so the sandbox always runs.
  const base = getMockSecurity(ticker)?.price ?? 100;
  const bars: Candle[] = [];
  let p = base;
  const now = Date.now();
  const n = 300;
  for (let i = 0; i < n; i++) {
    const o = p;
    p = Math.max(1, p * (1 + (Math.random() - 0.5) * 0.006));
    const c = p;
    const wick = Math.abs(c - o) + p * 0.001;
    const h = Math.max(o, c) + Math.random() * wick;
    const l = Math.min(o, c) - Math.random() * wick;
    const round = (x: number) => Math.round(x * 100) / 100;
    bars.push({ t: now - (n - i) * 5 * 60_000, o: round(o), h: round(h), l: round(l), c: round(c) });
  }
  return { source: "sample", bars };
}

export async function getNews(ticker: string): Promise<{ source: DataSource; news: NewsItem[] }> {
  if (isLiveEnabled()) {
    const live = await pgNews(ticker);
    if (live && live.length > 0) return { source: "live", news: live };
  }
  return { source: "sample", news: MOCK_NEWS.filter((n) => n.ticker === ticker.toUpperCase()) };
}
