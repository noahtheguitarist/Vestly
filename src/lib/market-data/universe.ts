// The whole-US-market data layer.
//
// Polygon's grouped-daily endpoint returns every US-listed ticker's OHLCV for a
// given day in a SINGLE request (~12,500 rows), which is what makes a genuine
// full-market screen affordable on a 5-call/minute budget. We pull a handful of
// dated snapshots, join them against a cached ticker reference for names and asset
// types, and hand the result to the screeners.
//
// Everything is disk-cached: historical days never change, so they're cached for a
// month; the reference list for a week; the latest session for an hour.
import "server-only";
import type { SecurityType } from "@/lib/types";
import { cached, peek } from "./cache";
import { noteRateLimited, scheduled } from "./rate-limit";

const BASE = "https://api.polygon.io";

function apiKey(): string | undefined {
  return process.env.POLYGON_API_KEY?.trim() || undefined;
}

export function isLiveEnabled(): boolean {
  return Boolean(apiKey());
}

async function pgRaw<T>(url: string): Promise<T | null> {
  const key = apiKey();
  if (!key) return null;
  const sep = url.includes("?") ? "&" : "?";
  try {
    const res = await fetch(`${url}${sep}apiKey=${key}`, { cache: "no-store" });
    if (res.status === 429) {
      noteRateLimited();
      return null;
    }
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Every Polygon call in this module is queued behind the shared rate limiter. */
function pg<T>(path: string, timeoutMs?: number): Promise<T | null> {
  return scheduled(() => pgRaw<T>(BASE + path), timeoutMs);
}

// ---------------------------------------------------------------------------
// Trading calendar
// ---------------------------------------------------------------------------

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Today on the market's own calendar. UTC rolls over mid-afternoon ET, so a UTC
 *  date would name tomorrow while the session is still open. */
function easternYmd(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** Weekday dates walking backwards from `from`, skipping weekends. Holidays simply
 *  return an empty grouped payload, which callers skip past. */
export function recentWeekdays(count: number, offsetDays = 0): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - offsetDays);
  // US markets settle after our UTC "today" flips, so start from yesterday.
  d.setUTCDate(d.getUTCDate() - 1);
  while (out.length < count) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(ymd(d));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Grouped daily bars — the whole market in one request
// ---------------------------------------------------------------------------

export interface GroupedBar {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  n?: number;
  vw?: number;
}

type GroupedMap = Record<string, GroupedBar>;

interface GroupedResponse {
  status?: string;
  resultsCount?: number;
  results?: Array<{ T: string; o: number; h: number; l: number; c: number; v: number; n?: number; vw?: number }>;
}

const DAY_MS = 86_400_000;

async function groupedForDate(date: string): Promise<GroupedMap | null> {
  const res = await cached<GroupedMap>(`grouped-${date}`, 30 * DAY_MS, async () => {
    const data = await pg<GroupedResponse>(
      `/v2/aggs/grouped/locale/us/market/stocks/${date}?adjusted=true`,
    );
    if (!data?.results?.length) return null;
    const map: GroupedMap = {};
    for (const r of data.results) {
      if (!r.T || !r.c) continue;
      map[r.T] = { o: r.o, h: r.h, l: r.l, c: r.c, v: r.v, n: r.n, vw: r.vw };
    }
    return map;
  });
  return res?.value ?? null;
}

/** The most recent day with actual trading data, plus that day's bars. */
async function latestSession(): Promise<{ date: string; bars: GroupedMap } | null> {
  for (const date of recentWeekdays(5)) {
    const bars = await groupedForDate(date);
    if (bars && Object.keys(bars).length > 1000) return { date, bars };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ticker reference — names and asset types for the whole market
// ---------------------------------------------------------------------------

export interface TickerMeta {
  name: string;
  type: SecurityType;
  raw: string;
}

interface RefResponse {
  results?: Array<{ ticker: string; name?: string; type?: string }>;
  next_url?: string;
}

const FUND_TYPES = new Set(["ETF", "ETV", "ETN", "ETS", "FUND"]);
const SKIP_TYPES = new Set(["WARRANT", "RIGHT", "UNIT", "SP", "BOND"]);

const BOND_NAME = /\b(bond|treasur|muni|municipal|aggregate|tips|fixed income|govt|government|corporate debt|t-bill|ultrashort|duration|maturity|income etf)\b/i;

function classify(rawType: string | undefined, name: string): SecurityType {
  const t = (rawType ?? "").toUpperCase();
  if (FUND_TYPES.has(t)) return BOND_NAME.test(name) ? "bond" : "fund";
  return "stock";
}

/**
 * Paginates the full ticker reference (~13 requests) and caches it for a week.
 * The first cold call is slow because of the rate limiter, so callers should treat
 * a null result as "names not ready yet" and fall back to bare tickers.
 */
async function tickerReference(): Promise<Record<string, TickerMeta> | null> {
  const res = await cached<Record<string, TickerMeta>>("ticker-reference-v1", 7 * DAY_MS, async () => {
    const out: Record<string, TickerMeta> = {};
    let url: string | null = `/v3/reference/tickers?market=stocks&active=true&limit=1000`;
    let pages = 0;
    while (url && pages < 16) {
      const data: RefResponse | null = await pg<RefResponse>(url);
      if (!data?.results?.length) break;
      for (const r of data.results) {
        const type = (r.type ?? "").toUpperCase();
        if (SKIP_TYPES.has(type)) continue;
        const name = r.name ?? r.ticker;
        out[r.ticker] = { name, type: classify(r.type, name), raw: type };
      }
      pages += 1;
      url = data.next_url ? data.next_url.replace(BASE, "") : null;
    }
    return Object.keys(out).length > 500 ? out : null;
  });
  return res?.value ?? null;
}

/** Kick the reference build off without blocking a request on it. */
export function warmReference(): void {
  void tickerReference();
}

// ---------------------------------------------------------------------------
// The screened universe
// ---------------------------------------------------------------------------

export interface MarketRow {
  ticker: string;
  name: string;
  type: SecurityType;
  price: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  /** Liquidity: shares x price. The single best filter for "can I actually trade this". */
  dollarVolume: number;
  /**
   * Dollar volume averaged across the sampled sessions. This is the honest size
   * proxy: a micro-cap that spikes on one day of news clears `dollarVolume` but not
   * this, which is what keeps single-day pops out of long-term recommendations.
   */
  avgDollarVolume: number;
  trades: number;
  /** Intraday range as a % of price — how much room a day trade has to work with. */
  dayRangePct: number;
  /** Overnight gap vs the prior close, in %. */
  gapPct: number;
  /** Today's volume vs its own 5-day average. >1.5 means unusual interest. */
  relVolume: number;
  /** Average true range over the sampled sessions, as a % of price. */
  atrPct: number;
  ret1M?: number;
  ret3M?: number;
  ret12M?: number;
}

export interface Universe {
  rows: MarketRow[];
  asOf: string;
  /** How many US tickers were actually examined. */
  screened: number;
  source: "live" | "sample";
  /** True when names/types came back as bare tickers because the reference is still building. */
  namesPending: boolean;
  stale: boolean;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/**
 * Builds the screened universe: every liquid US-listed ticker with the statistics
 * both screeners need. Illiquid names are dropped early — a $40k/day ticker is not
 * something a retail account can enter and exit without moving the price.
 */
async function buildUniverse(): Promise<Universe | null> {
  const latest = await latestSession();
  if (!latest) return null;

  // A handful of recent sessions for relative volume and ATR, plus two long
  // lookbacks for momentum. Missing days degrade gracefully.
  const recentDates = recentWeekdays(6).filter((d) => d !== latest.date).slice(0, 4);
  const recent: GroupedMap[] = [];
  for (const d of recentDates) {
    const bars = await groupedForDate(d);
    if (bars) recent.push(bars);
    if (recent.length >= 3) break;
  }

  const [monthAgo, yearAgo] = await Promise.all([
    groupedForDate(recentWeekdays(1, 30)[0]),
    groupedForDate(recentWeekdays(1, 365)[0]),
  ]);
  const quarterAgo = await groupedForDate(recentWeekdays(1, 91)[0]);

  const ref = await tickerReference();
  const prev = recent[0];

  const rows: MarketRow[] = [];
  for (const [ticker, bar] of Object.entries(latest.bars)) {
    // Skip preferreds, warrants, rights and other non-investable share classes.
    if (ticker.includes(".") || ticker.length > 5) continue;
    const meta = ref?.[ticker];
    if (ref && !meta) continue;

    const price = bar.c;
    const dollarVolume = price * bar.v;
    if (price < 1 || dollarVolume < 1_000_000) continue;

    const prevClose = prev?.[ticker]?.c;
    const volHistory = recent.map((m) => m[ticker]?.v).filter((v): v is number => !!v);
    const avgVol = mean(volHistory);

    // Averaged over every sampled session including today, so one outlier day can't
    // carry a thin name over a liquidity threshold.
    const dollarHistory = recent
      .map((m) => m[ticker])
      .filter((b): b is GroupedBar => !!b)
      .map((b) => b.c * b.v);
    const avgDollarVolume = mean([...dollarHistory, dollarVolume]);

    const trueRanges = recent
      .map((m) => m[ticker])
      .filter((b): b is GroupedBar => !!b)
      .map((b) => (b.h - b.l) / (b.c || 1));

    rows.push({
      ticker,
      name: meta?.name ?? ticker,
      type: meta?.type ?? "stock",
      price,
      open: bar.o,
      high: bar.h,
      low: bar.l,
      volume: bar.v,
      dollarVolume,
      avgDollarVolume,
      trades: bar.n ?? 0,
      dayRangePct: ((bar.h - bar.l) / price) * 100,
      gapPct: prevClose ? ((bar.o - prevClose) / prevClose) * 100 : 0,
      relVolume: avgVol > 0 ? bar.v / avgVol : 1,
      atrPct: mean([...trueRanges, (bar.h - bar.l) / price]) * 100,
      ret1M: pctChange(monthAgo?.[ticker]?.c, price),
      ret3M: pctChange(quarterAgo?.[ticker]?.c, price),
      ret12M: pctChange(yearAgo?.[ticker]?.c, price),
    });
  }

  return {
    rows,
    asOf: latest.date,
    screened: Object.keys(latest.bars).length,
    source: "live",
    namesPending: !ref,
    stale: false,
  };
}

function pctChange(from: number | undefined, to: number): number | undefined {
  if (!from || from <= 0) return undefined;
  return ((to - from) / from) * 100;
}

/**
 * The public entry point. Cached for an hour; on a cold cache during a rate-limit
 * cooldown it returns the previous build rather than nothing.
 */
export async function marketUniverse(): Promise<Universe | null> {
  if (!isLiveEnabled()) return null;
  const res = await cached<Universe>("universe-v2", 60 * 60_000, buildUniverse);
  if (!res) {
    const stale = await peek<Universe>("universe-v2");
    return stale ? { ...stale.value, stale: true } : null;
  }
  return { ...res.value, stale: res.stale };
}

// ---------------------------------------------------------------------------
// Intraday bars for the finalists
// ---------------------------------------------------------------------------

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/**
 * Minute bars for one ticker over the last few sessions. This is the finest
 * resolution the current Polygon plan exposes; true second-by-second streaming
 * requires a paid real-time plan (the shape of this function doesn't change).
 */
export async function intradayBars(ticker: string, minutes = 5): Promise<Bar[] | null> {
  // `recentWeekdays` starts from yesterday because grouped *daily* bars aren't
  // published until after the close. Intraday aggregates have no such wait, so
  // ending the range yesterday left the replay chart a full session stale.
  const to = easternYmd();
  const from = recentWeekdays(5).slice(-1)[0];
  const key = `intraday-${ticker}-${minutes}-${to}`;
  // Short enough that an open session keeps moving rather than freezing for ten
  // minutes at a time.
  const res = await cached<Bar[]>(key, 2 * 60_000, async () => {
    const data = await pg<{
      results?: Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>;
    }>(
      `/v2/aggs/ticker/${ticker.toUpperCase()}/range/${minutes}/minute/${from}/${to}?adjusted=true&sort=asc&limit=50000`,
    );
    if (!data?.results?.length) return null;
    return data.results.map((r) => ({ t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v }));
  });
  return res?.value ?? null;
}
