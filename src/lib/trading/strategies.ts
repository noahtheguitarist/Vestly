// Layer 2 — strategy engine. Pure functions: given a price series, emit a buy/sell/hold
// signal. Vestly auto-selects the strategy for the user; these stay explainable so we can
// tell the user, in plain language, what their bot is doing and why.

export type Signal = "buy" | "sell" | "hold";

export interface Strategy {
  id: string;
  name: string;
  short: string; // one-liner
  description: string; // plain-language explanation
  style: "Calmer" | "Balanced" | "More active";
}

export const STRATEGIES: Strategy[] = [
  {
    id: "meanrev",
    name: "Mean reversion",
    short: "Buys dips, sells spikes",
    description:
      "Assumes the price tends to drift back toward its recent average. It buys when the price falls unusually far below that average and sells when it stretches above it. Calmer and fewer trades — a gentle place to start.",
    style: "Calmer",
  },
  {
    id: "rsi",
    name: "RSI reversal",
    short: "Buys oversold, sells overbought",
    description:
      "Uses the RSI momentum gauge: it buys when a stock looks oversold (RSI below 30) and sells when it looks overbought (RSI above 70). Bets on short-term bounces back toward normal.",
    style: "Calmer",
  },
  {
    id: "sma",
    name: "Moving-average crossover",
    short: "Follows the trend",
    description:
      "Buys when a fast average of the price crosses above a slower one (momentum turning up) and sells when it crosses back below. A classic trend-follower — steadier, catches sustained moves.",
    style: "Balanced",
  },
  {
    id: "macd",
    name: "MACD trend",
    short: "Trades momentum shifts",
    description:
      "Watches the gap between two moving averages (the MACD). When momentum flips from negative to positive it buys, and sells when it flips back. More responsive than a plain crossover.",
    style: "Balanced",
  },
  {
    id: "momentum",
    name: "Momentum",
    short: "Rides fast movers",
    description:
      "Measures how fast the price is rising or falling over the last several bars and trades in that direction once the move is strong enough. The most active — more trades, bigger swings.",
    style: "More active",
  },
];

export function strategyById(id: string): Strategy {
  return STRATEGIES.find((s) => s.id === id) ?? STRATEGIES[0];
}

// ---- indicators ----

export function sma(v: number[], period: number, end: number): number | null {
  if (end + 1 < period) return null;
  let sum = 0;
  for (let i = end - period + 1; i <= end; i++) sum += v[i];
  return sum / period;
}

export function stddev(v: number[], period: number, end: number): number | null {
  const mean = sma(v, period, end);
  if (mean == null) return null;
  let s = 0;
  for (let i = end - period + 1; i <= end; i++) s += (v[i] - mean) ** 2;
  return Math.sqrt(s / period);
}

export function rsi(v: number[], period: number, end: number): number | null {
  if (end < period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = end - period + 1; i <= end; i++) {
    const d = v[i] - v[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  const avgLoss = loss / period;
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + gain / period / avgLoss);
}

export function ema(v: number[], period: number, end: number): number | null {
  if (end + 1 < period) return null;
  const k = 2 / (period + 1);
  let e = sma(v, period, period - 1)!;
  for (let i = period; i <= end; i++) e = v[i] * k + e * (1 - k);
  return e;
}

// ---- signals ----

const FAST = 5;
const SLOW = 20;

export function signalAt(strategyId: string, closes: number[], i: number): Signal {
  if (i < 2) return "hold";

  if (strategyId === "sma") {
    const f = sma(closes, FAST, i);
    const s = sma(closes, SLOW, i);
    const fp = sma(closes, FAST, i - 1);
    const sp = sma(closes, SLOW, i - 1);
    if (f == null || s == null || fp == null || sp == null) return "hold";
    if (fp <= sp && f > s) return "buy";
    if (fp >= sp && f < s) return "sell";
    return "hold";
  }

  if (strategyId === "rsi") {
    const r = rsi(closes, 14, i);
    if (r == null) return "hold";
    if (r < 30) return "buy";
    if (r > 70) return "sell";
    return "hold";
  }

  if (strategyId === "meanrev") {
    const mean = sma(closes, SLOW, i);
    const sd = stddev(closes, SLOW, i);
    if (mean == null || sd == null || sd === 0) return "hold";
    const z = (closes[i] - mean) / sd;
    if (z < -1.5) return "buy";
    if (z > 1.2) return "sell";
    return "hold";
  }

  if (strategyId === "macd") {
    const m = macd(closes, i);
    const mp = macd(closes, i - 1);
    if (m == null || mp == null) return "hold";
    if (mp <= 0 && m > 0) return "buy";
    if (mp >= 0 && m < 0) return "sell";
    return "hold";
  }

  if (strategyId === "momentum") {
    const roc = rateOfChange(closes, 10, i);
    if (roc == null) return "hold";
    if (roc > 0.4) return "buy";
    if (roc < -0.4) return "sell";
    return "hold";
  }

  return "hold";
}

function macd(closes: number[], i: number): number | null {
  const e12 = ema(closes, 12, i);
  const e26 = ema(closes, 26, i);
  if (e12 == null || e26 == null) return null;
  return e12 - e26;
}

function rateOfChange(closes: number[], period: number, i: number): number | null {
  if (i < period) return null;
  const past = closes[i - period];
  if (!past) return null;
  return ((closes[i] - past) / past) * 100;
}

export function indicatorReadout(strategyId: string, closes: number[], i: number): string {
  if (strategyId === "sma") {
    const f = sma(closes, FAST, i);
    const s = sma(closes, SLOW, i);
    return f == null || s == null ? "warming up…" : `fast ${f.toFixed(2)} vs slow ${s.toFixed(2)}`;
  }
  if (strategyId === "rsi") {
    const r = rsi(closes, 14, i);
    return r == null ? "warming up…" : `RSI ${r.toFixed(0)}`;
  }
  if (strategyId === "meanrev") {
    const mean = sma(closes, SLOW, i);
    const sd = stddev(closes, SLOW, i);
    if (mean == null || sd == null || sd === 0) return "warming up…";
    return `${((closes[i] - mean) / sd).toFixed(1)}σ from average`;
  }
  if (strategyId === "macd") {
    const m = macd(closes, i);
    return m == null ? "warming up…" : `MACD ${m.toFixed(2)}`;
  }
  if (strategyId === "momentum") {
    const roc = rateOfChange(closes, 10, i);
    return roc == null ? "warming up…" : `momentum ${roc.toFixed(1)}%`;
  }
  return "";
}

/**
 * Auto-select a strategy for the user. Lower income → calmer, fewer-trade strategies;
 * higher income (more capacity to absorb swings) → more active ones. Returns the id plus a
 * plain reason we can show the user, since Vestly picks this for them.
 */
export function recommendStrategy(monthlyIncome: number): { id: string; reason: string } {
  if (monthlyIncome < 4000) {
    return {
      id: "meanrev",
      reason:
        "On a tighter income we start you on the calmest strategy — it trades less often and buys dips rather than chasing fast moves, keeping swings smaller while you learn.",
    };
  }
  if (monthlyIncome < 8000) {
    return {
      id: "sma",
      reason:
        "With steady income you can handle a balanced trend-follower — it rides sustained moves and avoids over-trading, a solid middle ground.",
    };
  }
  return {
    id: "macd",
    reason:
      "With more income to absorb volatility, we use a more responsive momentum strategy that reacts faster to shifts — more active, in exchange for bigger swings.",
  };
}
