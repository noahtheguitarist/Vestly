// Layer 2 — strategy engine. Pure functions: given a price series, emit a buy/sell/hold
// signal. Beginner-friendly, indicator-based; ML models could slot in behind the same interface.

export type Signal = "buy" | "sell" | "hold";

export interface Strategy {
  id: string;
  name: string;
  description: string;
}

export const STRATEGIES: Strategy[] = [
  {
    id: "sma",
    name: "Moving-average crossover",
    description:
      "Buys when a fast average of the price crosses above a slower one (momentum turning up) and sells when it crosses back below. A classic trend-following rule.",
  },
  {
    id: "rsi",
    name: "RSI reversal",
    description:
      "Buys when the stock looks oversold (RSI below 30) and sells when it looks overbought (RSI above 70). Bets on short-term bounces back toward the average.",
  },
];

export function sma(values: number[], period: number, end: number): number | null {
  if (end + 1 < period) return null;
  let sum = 0;
  for (let i = end - period + 1; i <= end; i++) sum += values[i];
  return sum / period;
}

export function rsi(values: number[], period: number, end: number): number | null {
  if (end < period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = end - period + 1; i <= end; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  const avgLoss = loss / period;
  if (avgLoss === 0) return 100;
  const rs = gain / period / avgLoss;
  return 100 - 100 / (1 + rs);
}

const FAST = 5;
const SLOW = 20;
const RSI_PERIOD = 14;

/** The signal at bar index `i` given closes[0..i]. */
export function signalAt(strategyId: string, closes: number[], i: number): Signal {
  if (i < 1) return "hold";

  if (strategyId === "sma") {
    const f = sma(closes, FAST, i);
    const s = sma(closes, SLOW, i);
    const fPrev = sma(closes, FAST, i - 1);
    const sPrev = sma(closes, SLOW, i - 1);
    if (f == null || s == null || fPrev == null || sPrev == null) return "hold";
    if (fPrev <= sPrev && f > s) return "buy";
    if (fPrev >= sPrev && f < s) return "sell";
    return "hold";
  }

  if (strategyId === "rsi") {
    const r = rsi(closes, RSI_PERIOD, i);
    if (r == null) return "hold";
    if (r < 30) return "buy";
    if (r > 70) return "sell";
    return "hold";
  }

  return "hold";
}

/** Small readout of the indicators driving the current decision, for the UI. */
export function indicatorReadout(strategyId: string, closes: number[], i: number): string {
  if (strategyId === "sma") {
    const f = sma(closes, FAST, i);
    const s = sma(closes, SLOW, i);
    if (f == null || s == null) return "warming up…";
    return `fast ${f.toFixed(2)} vs slow ${s.toFixed(2)}`;
  }
  if (strategyId === "rsi") {
    const r = rsi(closes, RSI_PERIOD, i);
    if (r == null) return "warming up…";
    return `RSI ${r.toFixed(0)}`;
  }
  return "";
}
