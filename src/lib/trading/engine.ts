// Layers 3 & 4 — risk management + paper execution. Every signal is checked against the
// rules (max position size, stop-loss, daily loss cap) BEFORE it becomes a paper order.
import type { Signal } from "./strategies";

export interface TradeRules {
  maxPositionValue: number; // largest $ allowed in a single position
  stopLossPct: number; // auto-exit if a position falls this % below entry
  dailyLossCap: number; // halt trading once realized losses hit this $ for the session
}

export interface Position {
  shares: number;
  avgPrice: number;
}

export interface PaperAccount {
  startingCash: number;
  cash: number;
  position: Position | null;
  realizedPnl: number;
  dayLoss: number; // running realized loss this session (positive number)
  halted: boolean;
  haltReason?: string;
}

export interface TradeEvent {
  id: string;
  time: number;
  side: "buy" | "sell" | "stop";
  shares: number;
  price: number;
  reason: string;
}

export function newAccount(startingCash: number): PaperAccount {
  return {
    startingCash,
    cash: startingCash,
    position: null,
    realizedPnl: 0,
    dayLoss: 0,
    halted: false,
  };
}

export function equity(acct: PaperAccount, price: number): number {
  return acct.cash + (acct.position ? acct.position.shares * price : 0);
}

/**
 * Advance the account one bar. Applies the stop-loss first (risk layer), then the strategy
 * signal, sizing buys to respect maxPositionValue and available cash. Returns any executed
 * paper trade plus an optional note when the risk layer blocks or halts.
 */
export function stepEngine(
  acct: PaperAccount,
  price: number,
  signal: Signal,
  rules: TradeRules,
): { account: PaperAccount; trade?: TradeEvent; note?: string } {
  if (acct.halted) return { account: acct };
  let a: PaperAccount = { ...acct };
  const mkId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // Risk layer: stop-loss check on any open position, before acting on the signal.
  if (a.position) {
    const downPct = ((a.position.avgPrice - price) / a.position.avgPrice) * 100;
    if (downPct >= rules.stopLossPct) {
      const shares = a.position.shares;
      const pnl = (price - a.position.avgPrice) * shares;
      a = applyRealized(a, pnl, price * shares);
      const halted = checkHalt(a, rules);
      return {
        account: halted,
        trade: {
          id: mkId(),
          time: Date.now(),
          side: "stop",
          shares,
          price,
          reason: `Stop-loss: down ${downPct.toFixed(1)}% from entry`,
        },
      };
    }
  }

  if (signal === "buy" && !a.position) {
    const budget = Math.min(rules.maxPositionValue, a.cash);
    const shares = price > 0 ? Math.floor((budget / price) * 10000) / 10000 : 0;
    if (shares <= 0) {
      return { account: a, note: "Buy signal blocked — not enough cash for a position." };
    }
    const cost = shares * price;
    a.cash -= cost;
    a.position = { shares, avgPrice: price };
    return {
      account: a,
      trade: { id: mkId(), time: Date.now(), side: "buy", shares, price, reason: "Strategy buy signal" },
    };
  }

  if (signal === "sell" && a.position) {
    const shares = a.position.shares;
    const pnl = (price - a.position.avgPrice) * shares;
    a = applyRealized(a, pnl, price * shares);
    const halted = checkHalt(a, rules);
    return {
      account: halted,
      trade: { id: mkId(), time: Date.now(), side: "sell", shares, price, reason: "Strategy sell signal" },
    };
  }

  return { account: a };
}

function applyRealized(a: PaperAccount, pnl: number, proceeds: number): PaperAccount {
  const next: PaperAccount = {
    ...a,
    cash: a.cash + proceeds,
    position: null,
    realizedPnl: a.realizedPnl + pnl,
    dayLoss: a.dayLoss + (pnl < 0 ? -pnl : 0),
  };
  return next;
}

function checkHalt(a: PaperAccount, rules: TradeRules): PaperAccount {
  if (rules.dailyLossCap > 0 && a.dayLoss >= rules.dailyLossCap) {
    return { ...a, halted: true, haltReason: `Daily loss cap of ${rules.dailyLossCap} reached — trading paused.` };
  }
  return a;
}
