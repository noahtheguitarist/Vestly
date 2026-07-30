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
  pgQuotesMany,
  pgQuote,
  pgDailyHistory,
  pgBuildSecurity,
  pgNews,
  pgDetails,
  pgPrevClose,
  pgIntraday,
  quoteFromHistory,
} from "./polygon";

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
      const quotes = await pgQuotesMany(top.map((r) => r.ticker));
      const results: SearchResult[] = top.map((r) => {
        const q = quotes.get(r.ticker.toUpperCase());
        return {
          ticker: r.ticker,
          name: r.name,
          type: r.type,
          price: q?.price,
          changeDay: q?.changeDay,
          changeDayPct: q?.changeDayPct,
        };
      });
      // Bonds aren't in Polygon's stock universe — blend in sample bond matches.
      if (!type || type === "bond") {
        const bonds = mockSearch(query, "bond");
        results.push(...bonds);
      }
      return { source: "live", results };
    }
  }
  return { source: "sample", results: mockSearch(query, type) };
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

export async function resolveSecurity(
  ticker: string,
): Promise<{ source: DataSource; security: Security } | null> {
  const mock = getMockSecurity(ticker);

  if (isLiveEnabled()) {
    if (mock) {
      // Curated sample tickers keep their AI narrative but get live numbers layered on.
      const [quote, history] = await Promise.all([pgQuote(ticker), pgDailyHistory(ticker, 3)]);
      if (quote || history) {
        // Fall back to history-derived price/change when the real-time snapshot is gated.
        const effQuote = quote ?? quoteFromHistory(history);
        return { source: "live", security: mergeLive(mock, effQuote, history) };
      }
      return { source: "sample", security: mock };
    }
    // Any other US ticker — build it entirely from live data.
    const live = await pgBuildSecurity(ticker);
    if (live) return { source: "live", security: live };
  }

  if (mock) return { source: "sample", security: mock };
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
