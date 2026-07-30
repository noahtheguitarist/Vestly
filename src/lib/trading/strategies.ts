// Layer 2 — strategy engine. Signals are computed on OHLC candles and can go BOTH ways
// (long or short), so the bot can profit whether the stock rises or falls. Strategies are
// beginner-explainable versions of the price-action ideas real day traders use.

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export type Signal = "long" | "short" | "hold";

export interface Strategy {
  id: string;
  name: string;
  short: string;
  description: string;
  style: "Calmer" | "Balanced" | "More active";
}

export const STRATEGIES: Strategy[] = [
  {
    id: "trend",
    name: "Daily-bias trend",
    short: "Leans with the bigger trend",
    description:
      "First reads the broader trend to set a daily bias (lean long or short), then rides moves in that direction and steps aside against it. Calmer — it avoids fighting the tide.",
    style: "Calmer",
  },
  {
    id: "reversal",
    name: "Key reversal levels",
    short: "Fades over-extended moves",
    description:
      "After the price runs unusually far in one direction, it bets on a bounce the other way — buying sharp dips and shorting sharp spikes back toward the average.",
    style: "Balanced",
  },
  {
    id: "choch",
    name: "Change of Character (CHOCH)",
    short: "Trades breaks of structure",
    description:
      "Watches market structure for a 'change of character' — a fresh higher-high (go long) or lower-low (go short) that breaks the recent range, signalling momentum may be flipping into a new trend.",
    style: "More active",
  },
  {
    id: "fvg",
    name: "Fair Value Gaps",
    short: "Trades price imbalances",
    description:
      "Looks for a Fair Value Gap — a three-candle imbalance where price moved so fast it left a gap. It enters in the gap's direction (long or short), expecting price to fill the gap and continue.",
    style: "More active",
  },
];

export function strategyById(id: string): Strategy {
  return STRATEGIES.find((s) => s.id === id) ?? STRATEGIES[0];
}

// ---- indicators ----

function sma(v: number[], period: number, end: number): number | null {
  if (end + 1 < period) return null;
  let sum = 0;
  for (let i = end - period + 1; i <= end; i++) sum += v[i];
  return sum / period;
}

function stddev(v: number[], period: number, end: number): number | null {
  const mean = sma(v, period, end);
  if (mean == null) return null;
  let s = 0;
  for (let i = end - period + 1; i <= end; i++) s += (v[i] - mean) ** 2;
  return Math.sqrt(s / period);
}

function swingHigh(bars: Bar[], lookback: number, end: number): number {
  let hi = -Infinity;
  for (let j = Math.max(0, end - lookback); j < end; j++) hi = Math.max(hi, bars[j].h);
  return hi;
}
function swingLow(bars: Bar[], lookback: number, end: number): number {
  let lo = Infinity;
  for (let j = Math.max(0, end - lookback); j < end; j++) lo = Math.min(lo, bars[j].l);
  return lo;
}

// Daily bias: is price above or below its longer-run average? Gates trade direction.
function biasAt(closes: number[], i: number): "long" | "short" | "neutral" {
  const m = sma(closes, 50, i);
  if (m == null) return "neutral";
  return closes[i] > m ? "long" : "short";
}

// ---- signals ----

export function signalAt(id: string, bars: Bar[], i: number): Signal {
  if (i < 30) return "hold";
  const closes = bars.slice(0, i + 1).map((b) => b.c);
  const bias = biasAt(closes, i);

  if (id === "trend") {
    const f = sma(closes, 5, i);
    const s = sma(closes, 20, i);
    const fp = sma(closes, 5, i - 1);
    const sp = sma(closes, 20, i - 1);
    if (f == null || s == null || fp == null || sp == null) return "hold";
    if (fp <= sp && f > s && bias !== "short") return "long";
    if (fp >= sp && f < s && bias !== "long") return "short";
    return "hold";
  }

  if (id === "reversal") {
    const mean = sma(closes, 20, i);
    const sd = stddev(closes, 20, i);
    if (mean == null || sd == null || sd === 0) return "hold";
    const z = (closes[i] - mean) / sd;
    if (z < -1.6) return "long";
    if (z > 1.6) return "short";
    return "hold";
  }

  if (id === "choch") {
    const sh = swingHigh(bars, 12, i);
    const sl = swingLow(bars, 12, i);
    if (bars[i].c > sh) return "long"; // bullish change of character
    if (bars[i].c < sl) return "short"; // bearish change of character
    return "hold";
  }

  if (id === "fvg") {
    // Bullish FVG: candle i-2 high below candle i low (gap up). Bearish: mirror.
    if (bars[i - 2].h < bars[i].l && bias !== "short") return "long";
    if (bars[i - 2].l > bars[i].h && bias !== "long") return "short";
    return "hold";
  }

  return "hold";
}

export function indicatorReadout(id: string, bars: Bar[], i: number): string {
  if (i < 30) return "warming up…";
  const closes = bars.slice(0, i + 1).map((b) => b.c);
  const bias = biasAt(closes, i);
  if (id === "trend") {
    const f = sma(closes, 5, i);
    const s = sma(closes, 20, i);
    return f == null || s == null ? "warming up…" : `bias ${bias} · fast ${f.toFixed(2)}/slow ${s.toFixed(2)}`;
  }
  if (id === "reversal") {
    const mean = sma(closes, 20, i);
    const sd = stddev(closes, 20, i);
    if (mean == null || sd == null || sd === 0) return "warming up…";
    return `${((closes[i] - mean) / sd).toFixed(1)}σ from average`;
  }
  if (id === "choch") {
    return `bias ${bias} · watching structure`;
  }
  if (id === "fvg") {
    return `bias ${bias} · scanning for gaps`;
  }
  return "";
}

/** Vestly auto-selects the strategy from income: calmer for lower income, more active for higher. */
export function recommendStrategy(monthlyIncome: number): { id: string; reason: string } {
  if (monthlyIncome < 4000) {
    return {
      id: "trend",
      reason:
        "On a tighter income we start you on the calmest approach — it leans with the broader trend and steps aside rather than fighting it, keeping swings smaller while you learn.",
    };
  }
  if (monthlyIncome < 8000) {
    return {
      id: "choch",
      reason:
        "With steady income you can handle a structure-based strategy — it trades breaks of market structure (a 'change of character'), catching momentum shifts in either direction.",
    };
  }
  return {
    id: "fvg",
    reason:
      "With more income to absorb volatility, we use the most precise, active approach — trading Fair Value Gap imbalances long or short, the kind of setup active traders hunt for.",
  };
}
