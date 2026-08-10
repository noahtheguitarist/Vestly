// When live minute bars can't be fetched (rate limit, or a plan without intraday
// history), the engine still needs a price path to trade. Rather than an arbitrary
// random walk, this generates one calibrated to the ticker's REAL measured
// statistics — its actual close, its actual average true range, its actual opening
// gap — so the simulation behaves like the stock it's named after.
//
// Anything driven by this is labelled "Simulated intraday" in the UI. It is never
// presented as live tape.
import type { Bar } from "@/lib/market-data/universe";

/** Deterministic PRNG so a given ticker replays identically within a session. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface SynthInput {
  ticker: string;
  price: number;
  atrPct: number;
  gapPct: number;
  volume: number;
}

/**
 * Builds `count` five-minute bars ending at the last close. Volatility per bar is
 * derived from the daily ATR (a trading day is ~78 five-minute bars, and volatility
 * scales with the square root of time), with a U-shaped intraday volume curve.
 */
export function synthIntraday(input: SynthInput, count = 320): Bar[] {
  const rand = mulberry32(seedOf(input.ticker + input.price.toFixed(2)));
  const barsPerDay = 78;
  const perBarVol = (input.atrPct / 100) / Math.sqrt(barsPerDay);
  // A mild drift in the gap's direction — gaps tend to see continuation intraday.
  const drift = (input.gapPct / 100) / (barsPerDay * 3);

  const bars: Bar[] = [];
  // Walk backwards from the known close so the series ENDS at the real price.
  let p = input.price;
  const path: number[] = [p];
  for (let i = 1; i < count; i++) {
    const u1 = Math.max(rand(), 1e-6);
    const u2 = rand();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    p = p / (1 + drift + perBarVol * z);
    path.push(Math.max(0.5, p));
  }
  path.reverse();

  const now = Date.now();
  const avgVolPerBar = input.volume / barsPerDay || 1;

  for (let i = 0; i < path.length; i++) {
    const o = i === 0 ? path[0] : path[i - 1];
    const c = path[i];
    const wick = Math.abs(c - o) + c * perBarVol * 0.6;
    const h = Math.max(o, c) + rand() * wick;
    const l = Math.min(o, c) - rand() * wick;
    // Volume is heaviest at the open and close, lightest at midday.
    const slot = (i % barsPerDay) / barsPerDay;
    const shape = 0.6 + 1.4 * (Math.pow(slot - 0.5, 2) * 4);
    bars.push({
      t: now - (path.length - i) * 5 * 60_000,
      o: round(o),
      h: round(h),
      l: round(Math.max(0.01, l)),
      c: round(c),
      v: Math.round(avgVolPerBar * shape * (0.7 + rand() * 0.6)),
    });
  }
  return bars;
}

function round(x: number): number {
  return Math.round(x * 100) / 100;
}
