// Layers 3 & 4 — risk management + paper execution, with long AND short support.
// Mark-to-market accounting keeps shorting clean: equity = starting cash + realized + unrealized.
import type { Signal } from "./strategies";

export interface TradeRules {
  maxPositionValue: number; // largest $ exposure in one position
  stopLossPct: number; // initial stop distance from entry
  dailyLossCap: number; // halt after this much realized loss this session
}

const RISK_REWARD_TRAIL = 4; // 1:4 rule — start trailing the stop once profit = 4x the initial risk

export type Side = "long" | "short";

export interface Position {
  side: Side;
  shares: number;
  avgPrice: number;
  stopPrice: number;
  trailing: boolean;
  entryIndex?: number; // bar index the position was opened at (for the chart)
}

export interface PaperAccount {
  startingCash: number;
  realizedPnl: number;
  dayLoss: number;
  halted: boolean;
  haltReason?: string;
  position: Position | null;
}

export interface TradeEvent {
  id: string;
  time: number;
  side: "buy" | "sell" | "short" | "cover" | "stop" | "switch";
  shares: number;
  price: number;
  reason: string;
  barIndex?: number; // set by the caller for chart markers
  ticker?: string;
}

export function newAccount(startingCash: number): PaperAccount {
  return { startingCash, realizedPnl: 0, dayLoss: 0, halted: false, position: null };
}

function unrealized(pos: Position | null, price: number): number {
  if (!pos) return 0;
  return (pos.side === "long" ? price - pos.avgPrice : pos.avgPrice - price) * pos.shares;
}

export function equity(acct: PaperAccount, price: number): number {
  return acct.startingCash + acct.realizedPnl + unrealized(acct.position, price);
}

function available(acct: PaperAccount): number {
  return Math.max(0, acct.startingCash + acct.realizedPnl);
}

const mkId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export function stepEngine(
  acct: PaperAccount,
  price: number,
  signal: Signal,
  rules: TradeRules,
): { account: PaperAccount; trade?: TradeEvent } {
  if (acct.halted) return { account: acct };
  let a: PaperAccount = { ...acct, position: acct.position ? { ...acct.position } : null };

  // --- Risk layer: trailing stop update + stop-out check on any open position ---
  if (a.position) {
    const pos = a.position;
    const risk = (pos.avgPrice * rules.stopLossPct) / 100;
    const profit = pos.side === "long" ? price - pos.avgPrice : pos.avgPrice - price;

    if (!pos.trailing && risk > 0 && profit >= RISK_REWARD_TRAIL * risk) {
      pos.trailing = true;
    }
    if (pos.trailing && risk > 0) {
      pos.stopPrice =
        pos.side === "long"
          ? Math.max(pos.stopPrice, price - risk)
          : Math.min(pos.stopPrice, price + risk);
    }

    const stopHit = pos.side === "long" ? price <= pos.stopPrice : price >= pos.stopPrice;
    if (stopHit) {
      const closed = applyHalt(closePosition(a, price), rules);
      return {
        account: closed,
        trade: {
          id: mkId(),
          time: Date.now(),
          side: "stop",
          shares: pos.shares,
          price,
          reason: pos.trailing ? "Trailing stop — locking in profit" : "Stop-loss hit",
        },
      };
    }
  }

  // --- Signal handling ---
  if (a.position) {
    const opposite =
      (signal === "long" && a.position.side === "short") ||
      (signal === "short" && a.position.side === "long");
    if (opposite) {
      const wasLong = a.position.side === "long";
      const shares = a.position.shares;
      a = applyHalt(closePosition(a, price), rules);
      return {
        account: a,
        trade: {
          id: mkId(),
          time: Date.now(),
          side: wasLong ? "sell" : "cover",
          shares,
          price,
          reason: "Signal flipped — closing position",
        },
      };
    }
    return { account: a };
  }

  // Flat: open a new position in the signal's direction.
  if (signal === "long" || signal === "short") {
    const budget = Math.min(rules.maxPositionValue, available(a));
    const shares = price > 0 ? Math.floor((budget / price) * 10000) / 10000 : 0;
    if (shares <= 0) return { account: a };
    const risk = (price * rules.stopLossPct) / 100;
    a.position = {
      side: signal,
      shares,
      avgPrice: price,
      stopPrice: signal === "long" ? price - risk : price + risk,
      trailing: false,
    };
    return {
      account: a,
      trade: {
        id: mkId(),
        time: Date.now(),
        side: signal === "long" ? "buy" : "short",
        shares,
        price,
        reason: signal === "long" ? "Long entry signal" : "Short entry signal",
      },
    };
  }

  return { account: a };
}

function closePosition(a: PaperAccount, price: number): PaperAccount {
  const pos = a.position!;
  const pnl = unrealized(pos, price);
  return {
    ...a,
    realizedPnl: a.realizedPnl + pnl,
    dayLoss: a.dayLoss + (pnl < 0 ? -pnl : 0),
    position: null,
  };
}

function applyHalt(a: PaperAccount, rules: TradeRules): PaperAccount {
  if (rules.dailyLossCap > 0 && a.dayLoss >= rules.dailyLossCap) {
    return { ...a, halted: true, haltReason: `Daily loss cap of ${rules.dailyLossCap} reached — trading paused.` };
  }
  return a;
}
