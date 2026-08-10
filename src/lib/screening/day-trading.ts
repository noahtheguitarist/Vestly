// Day-trading candidate selection, screened across the entire US market.
//
// The screen mirrors what a desk actually filters on before a strategy ever fires:
//
//   liquidity      — can I get in and out without moving the price against myself?
//   relative volume— is today unusual for THIS name, or just another quiet session?
//   range / ATR    — is there enough movement to pay for the risk?
//   spread proxy   — how much does the round trip cost before I'm even right?
//   catalyst       — did it gap, and is that gap holding?
//
// Anything that fails a hard filter is dropped outright, however attractive the rest
// of its profile looks. A thin, wide-spread name with a great chart is still a trap.
import "server-only";
import type { MarketRow, Universe } from "@/lib/market-data/universe";
import { FALLBACK_UNIVERSE } from "./fallback-universe";

/** Below these, a retail day trade is not worth attempting. */
const MIN_PRICE = 5;
const MIN_DOLLAR_VOLUME = 50_000_000;
const MIN_ATR_PCT = 0.8;
/** Leveraged/inverse products decay and gap unpredictably. */
const EXCLUDE = /\b(2x|3x|-1x|ultrapro|ultra short|inverse|leveraged)\b/i;

export interface Candidate {
  ticker: string;
  name: string;
  type: string;
  price: number;
  /** 0-100 composite. */
  score: number;
  metrics: {
    dollarVolume: number;
    relVolume: number;
    atrPct: number;
    dayRangePct: number;
    gapPct: number;
    /** Estimated round-trip cost in basis points, from liquidity. */
    spreadBps: number;
  };
  /** Component scores, 0-1, so the UI can show WHY it ranked where it did. */
  factors: {
    liquidity: number;
    relativeVolume: number;
    volatility: number;
    spread: number;
    catalyst: number;
  };
  /** Concrete trade levels derived from ATR — never a bare "this looks good". */
  levels: {
    entry: number;
    stop: number;
    target: number;
    riskPerShare: number;
    rewardRatio: number;
  };
  /** Plain-language reasons, strongest first. */
  reasons: string[];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Spread isn't on the free data plan, so it's estimated from liquidity: heavily
 * traded names quote pennies wide, thin ones don't. Labelled as an estimate
 * everywhere it surfaces.
 */
function estimateSpreadBps(row: MarketRow): number {
  const notional = Math.max(1, row.dollarVolume);
  const raw = 120 / Math.pow(notional / 1_000_000, 0.45);
  return Math.max(0.6, Math.min(80, raw));
}

export function scoreCandidate(row: MarketRow): Candidate | null {
  if (row.price < MIN_PRICE) return null;
  if ((row.avgDollarVolume ?? row.dollarVolume) < MIN_DOLLAR_VOLUME) return null;
  if (row.atrPct < MIN_ATR_PCT) return null;
  if (EXCLUDE.test(row.name)) return null;

  const spreadBps = estimateSpreadBps(row);

  const factors = {
    // $50M is the floor, $5B is saturation.
    liquidity: clamp01((Math.log10(row.dollarVolume) - 7.7) / 2.0),
    // 1.0 is a normal day; 2.5x average volume is a genuine surge.
    relativeVolume: clamp01((row.relVolume - 0.9) / 1.6),
    // Enough movement to trade, but 6%+ daily range is chaos, not opportunity.
    volatility: clamp01((row.atrPct - 0.8) / 2.7) * (row.atrPct > 6 ? 0.55 : 1),
    // Cheaper round trip is strictly better.
    spread: clamp01(1 - (spreadBps - 0.6) / 20),
    // A gap is a catalyst; direction doesn't matter since the bot trades both ways.
    catalyst: clamp01(Math.abs(row.gapPct) / 4),
  };

  const score =
    (factors.liquidity * 0.26 +
      factors.relativeVolume * 0.24 +
      factors.volatility * 0.24 +
      factors.spread * 0.14 +
      factors.catalyst * 0.12) *
    100;

  // Levels from ATR: risk one ATR, target three. Position sizing downstream divides
  // the risk budget by riskPerShare, so volatile names automatically get fewer shares.
  const atr = (row.atrPct / 100) * row.price;
  const long = row.gapPct >= 0;
  const entry = row.price;
  const stop = long ? entry - atr : entry + atr;
  const target = long ? entry + atr * 3 : entry - atr * 3;

  return {
    ticker: row.ticker,
    name: row.name,
    type: row.type,
    price: row.price,
    score,
    metrics: {
      dollarVolume: row.dollarVolume,
      relVolume: row.relVolume,
      atrPct: row.atrPct,
      dayRangePct: row.dayRangePct,
      gapPct: row.gapPct,
      spreadBps,
    },
    factors,
    levels: {
      entry,
      stop,
      target,
      riskPerShare: atr,
      rewardRatio: 3,
    },
    reasons: reasonsFor(row, factors, spreadBps),
  };
}

function reasonsFor(
  row: MarketRow,
  factors: Candidate["factors"],
  spreadBps: number,
): string[] {
  const out: Array<{ weight: number; text: string }> = [];

  out.push({
    weight: factors.liquidity,
    text: `Trades about ${money(row.dollarVolume)} a day, so orders fill near the quoted price instead of pushing it.`,
  });

  if (row.relVolume >= 1.25) {
    out.push({
      weight: factors.relativeVolume + 0.3,
      text: `Volume is running ${row.relVolume.toFixed(1)}x its recent average — unusual participation, which is what makes intraday moves follow through.`,
    });
  } else {
    out.push({
      weight: factors.relativeVolume,
      text: `Volume is roughly normal for this name (${row.relVolume.toFixed(1)}x average), so moves may be slower to develop.`,
    });
  }

  out.push({
    weight: factors.volatility,
    text: `Average daily range of ${row.atrPct.toFixed(1)}% gives a trade room to reach its target before the session ends.`,
  });

  if (Math.abs(row.gapPct) >= 0.8) {
    out.push({
      weight: factors.catalyst + 0.25,
      text: `Opened ${row.gapPct > 0 ? "up" : "down"} ${Math.abs(row.gapPct).toFixed(1)}% against the prior close — a gap that size usually means news, and news is what sets up a directional day.`,
    });
  }

  out.push({
    weight: factors.spread * 0.6,
    text: `Estimated round-trip cost around ${spreadBps.toFixed(1)} basis points, so the trade doesn't start meaningfully behind.`,
  });

  return out.sort((a, b) => b.weight - a.weight).map((r) => r.text);
}

function money(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
  return `$${n.toFixed(0)}`;
}

export interface ScanResult {
  candidates: Candidate[];
  screened: number;
  asOf: string;
  source: "live" | "sample";
  stale: boolean;
}

/**
 * Ranks the whole market and returns the top `count` names the engine should be
 * watching right now.
 */
export function scanMarket(universe: Universe | null, count = 5): ScanResult {
  const live = Boolean(universe?.rows?.length);
  const rows = live ? universe!.rows : FALLBACK_UNIVERSE;

  const candidates = rows
    .map(scoreCandidate)
    .filter((c): c is Candidate => c !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, count);

  return {
    candidates,
    screened: live ? (universe?.screened ?? rows.length) : rows.length,
    asOf: universe?.asOf ?? "sample data",
    source: live ? "live" : "sample",
    stale: universe?.stale ?? false,
  };
}
