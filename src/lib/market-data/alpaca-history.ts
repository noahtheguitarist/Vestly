// Recent sub-minute bars from Alpaca's historical trades API, at whatever width
// the live feed is bucketing at.
//
// The trade WebSocket only delivers prints from the moment it connects, so the
// chart and the indicators need context from *before* that to be useful. Seeding
// that context from Polygon's 5-minute aggregates put two different time units on
// one axis: every bar-count-based measure — the 78-bar VWAP lookback, ATR, the
// resulting stop distance — was silently averaging five-minute candles together
// with one-second candles. This warms up in the SAME unit the stream delivers, so
// the series is homogeneous end to end.
//
// Alpaca's *bars* endpoint has no sub-minute timeframe (`1Sec` is rejected), so
// this pulls raw trades and buckets them through the very same `candlesFrom` the
// live feed uses. Identical code path means a warmup candle and a live candle are
// built by the same rules — quiet seconds are absent from both, not zero-filled.
import "server-only";
import { fetchUpstream } from "./fetch-upstream";
import { cached } from "./cache";
import { candlesFrom, type LiveBar, type Tick } from "./realtime";

const DATA_BASE = "https://data.alpaca.markets";
/** Trades per request. A liquid name on IEX runs a few hundred per half hour. */
const PAGE_LIMIT = 10_000;
const MAX_PAGES = 5;

interface AlpacaTrade {
  /** RFC-3339 with nanosecond precision. */
  t: string;
  /** Price. */
  p: number;
  /** Size, in shares. */
  s: number;
}

function creds(): { key: string; secret: string } | null {
  const key = process.env.ALPACA_API_KEY?.trim();
  const secret = process.env.ALPACA_API_SECRET?.trim();
  return key && secret ? { key, secret } : null;
}

/** True when warmup can be served at all — same keys the stream uses. */
export function historyAvailable(): boolean {
  return creds() !== null;
}

async function fetchPage(
  symbol: string,
  start: string,
  end: string,
  pageToken: string | null,
): Promise<{ trades: AlpacaTrade[]; next: string | null } | null> {
  const c = creds();
  if (!c) return null;

  const params = new URLSearchParams({
    start,
    end,
    feed: process.env.ALPACA_FEED?.trim() || "iex",
    limit: String(PAGE_LIMIT),
    sort: "asc",
  });
  if (pageToken) params.set("page_token", pageToken);

  try {
    const res = await fetchUpstream(
      `${DATA_BASE}/v2/stocks/${encodeURIComponent(symbol)}/trades?${params}`,
      {
        headers: {
          "APCA-API-KEY-ID": c.key,
          "APCA-API-SECRET-KEY": c.secret,
        },
        cache: "no-store",
      },
    );
    if (!res?.ok) return null;
    const data = (await res.json()) as {
      trades?: AlpacaTrade[] | null;
      next_page_token?: string | null;
    };
    return { trades: data.trades ?? [], next: data.next_page_token ?? null };
  } catch {
    return null;
  }
}

async function load(
  symbol: string,
  minutes: number,
  bucketMs: number,
): Promise<LiveBar[] | null> {
  // Alpaca rejects an `end` in the future; back off a second to stay inside it.
  const end = new Date(Date.now() - 1_000).toISOString();
  const start = new Date(Date.now() - minutes * 60_000).toISOString();

  const ticks: Tick[] = [];
  let pageToken: string | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const res: { trades: AlpacaTrade[]; next: string | null } | null = await fetchPage(
      symbol,
      start,
      end,
      pageToken,
    );
    // A failed first page means no warmup at all; a failed later page still
    // leaves usable context, so keep whatever arrived.
    if (!res) return ticks.length > 0 ? candlesFrom(ticks, bucketMs) : null;

    for (const tr of res.trades) {
      const t = Date.parse(tr.t);
      if (!Number.isFinite(t) || !(tr.p > 0)) continue;
      ticks.push({ seq: ticks.length + 1, t, price: tr.p, size: tr.s ?? 0 });
    }

    pageToken = res.next;
    if (!pageToken) break;
  }

  return candlesFrom(ticks, bucketMs);
}

/**
 * Candles for roughly the last `minutes`, at whatever width the live feed is
 * using, cached briefly so several candidates warming up at once don't each
 * re-pull the same window.
 */
export async function warmupBars(
  symbol: string,
  minutes = 60,
  bucketMs = 1_000,
): Promise<LiveBar[] | null> {
  if (!creds()) return null;
  const ticker = symbol.toUpperCase();
  // Bucketed so the key is stable across the TTL rather than unique per call.
  const slot = Math.floor(Date.now() / 30_000);
  const res = await cached<LiveBar[]>(
    `alpaca-bars-${ticker}-${minutes}-${bucketMs}-${slot}`,
    30_000,
    () => load(ticker, minutes, bucketMs),
  );
  return res?.value ?? null;
}
