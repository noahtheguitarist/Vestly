// The pure half of the market-universe build: grouped daily bars in, screened rows
// out. No fetching, no caching, no `server-only`.
//
// This is split out so the build-time snapshot generator (scripts/build-market-
// snapshot.ts) and the running app compute the universe with exactly the same code.
// A snapshot built by different logic than the app expects is worse than no snapshot.
import type { SecurityType } from "../types";

export interface GroupedBar {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  n?: number;
  vw?: number;
}

export type GroupedMap = Record<string, GroupedBar>;

export interface TickerMeta {
  name: string;
  type: SecurityType;
  raw: string;
}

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

// ---------------------------------------------------------------------------
// Trading calendar
// ---------------------------------------------------------------------------

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Today on the market's own calendar. UTC rolls over mid-afternoon ET, so a UTC
 *  date would name tomorrow while the session is still open. */
export function easternYmd(d = new Date()): string {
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

export const FUND_TYPES = new Set(["ETF", "ETV", "ETN", "ETS", "FUND"]);
export const SKIP_TYPES = new Set(["WARRANT", "RIGHT", "UNIT", "SP", "BOND"]);

const BOND_NAME =
  /\b(bond|treasur|muni|municipal|aggregate|tips|fixed income|govt|government|corporate debt|t-bill|ultrashort|duration|maturity|income etf)\b/i;

/**
 * Whether a ticker is an ordinary share class a beginner could sensibly buy.
 *
 * The dot rule alone missed the format the exchanges actually use for the classes
 * this is meant to exclude: Polygon writes Morgan Stanley's Series E preferred as
 * `MSpE`, warrants as `ABCw`, rights as `ABCr` — a lowercase suffix letter, no
 * punctuation, well under five characters. Forty-two of them were sitting in the
 * screened universe, which put depositary-share preferreds into the search results
 * of an app for first-time investors, priced by nothing (Yahoo can't quote that
 * form either) and one tap from being added as a holding.
 *
 * Common stock and ETFs are plain A-Z, so requiring that is the whole rule.
 */
export function tradableTicker(ticker: string): boolean {
  return /^[A-Z]{1,5}$/.test(ticker);
}

export function classify(rawType: string | undefined, name: string): SecurityType {
  const t = (rawType ?? "").toUpperCase();
  if (FUND_TYPES.has(t)) return BOND_NAME.test(name) ? "bond" : "fund";
  return "stock";
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function pctChange(from: number | undefined, to: number): number | undefined {
  if (!from || from <= 0) return undefined;
  return ((to - from) / from) * 100;
}

export interface BuildInputs {
  latest: { date: string; bars: GroupedMap };
  /** Recent prior sessions, newest first, for relative volume and ATR. */
  recent: GroupedMap[];
  monthAgo: GroupedMap | null;
  quarterAgo: GroupedMap | null;
  yearAgo: GroupedMap | null;
  ref: Record<string, TickerMeta> | null;
}

/**
 * Joins the sampled sessions into the screened universe: every liquid US-listed
 * ticker with the statistics both screeners need. Illiquid names are dropped early —
 * a $40k/day ticker is not something a retail account can enter and exit without
 * moving the price.
 */
export function buildUniverseFrom(inputs: BuildInputs): Universe {
  const { latest, recent, monthAgo, quarterAgo, yearAgo, ref } = inputs;
  const prev = recent[0];

  const rows: MarketRow[] = [];
  for (const [ticker, bar] of Object.entries(latest.bars)) {
    // Skip preferreds, warrants, rights and other non-investable share classes.
    if (!tradableTicker(ticker)) continue;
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
