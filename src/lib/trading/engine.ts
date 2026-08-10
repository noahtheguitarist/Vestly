// Risk management and paper execution.
//
// Position size is derived from volatility, not from a fixed dollar amount: the bot
// risks the same amount of MONEY on every trade, so a jumpy stock automatically gets
// fewer shares than a calm one. Everything is mark-to-market, which keeps shorts
// honest — equity = starting cash + realized + unrealized, always.

import type { Decision, Signal } from "./strategies";

export interface TradeRules {
  /** Largest dollar exposure allowed in one position (the user's per-trade cap). */
  maxPositionValue: number;
  /** Dollars risked per trade — the distance to the stop, times shares. */
  riskPerTrade: number;
  /** Stop distance as a multiple of ATR. */
  atrStopMultiple: number;
  /** Halt for the day after this much realized loss. */
  dailyLossCap: number;
}

// --- The ratchet -----------------------------------------------------------
// Once a trade is up 3R, that 3R is locked in as a hard floor — the bot will not
// give those gains back. Past that point the exit trails 2.5R behind the best level
// the trade has reached, so a winner keeps running instead of being cut at a fixed
// target, but never round-trips more than 2.5R of open profit.
const RATCHET_TRIGGER_R = 3;
const RATCHET_TRAIL_R = 2.5;

export type Side = "long" | "short";

export interface Position {
  side: Side;
  shares: number;
  avgPrice: number;
  /** Current forced-exit price. Only ever moves in the profitable direction. */
  stopPrice: number;
  /** The initial risk per share (1R) — every R multiple is measured against this. */
  riskPerShare: number;
  /** Best R multiple this trade has reached. */
  peakR: number;
  /** R multiple currently locked in, once the ratchet has engaged. */
  lockedR: number;
  entryIndex: number;
  entryTime: number;
  /** The target shown on the chart (3R), for reference. */
  targetPrice: number;
  /** Why this trade was taken. */
  confluences: string[];
}

export interface PaperAccount {
  startingCash: number;
  realizedPnl: number;
  /** Realized losses today, for the circuit breaker. */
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
  /** Realized P&L, on closing events. */
  pnl?: number;
  /** R multiple achieved, on closing events. */
  rMultiple?: number;
  /** Dollars actually at risk, on opening events. */
  riskAmount?: number;
  barIndex?: number;
  ticker?: string;
  /** The confluence that justified an entry. */
  confluences?: string[];
  stopPrice?: number;
  targetPrice?: number;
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

/** How far the trade is in the money, in multiples of the initial risk. */
export function rMultiple(pos: Position, price: number): number {
  if (pos.riskPerShare <= 0) return 0;
  const move = pos.side === "long" ? price - pos.avgPrice : pos.avgPrice - price;
  return move / pos.riskPerShare;
}

function available(acct: PaperAccount): number {
  return Math.max(0, acct.startingCash + acct.realizedPnl);
}

const mkId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export interface StepResult {
  account: PaperAccount;
  trade?: TradeEvent;
}

export function stepEngine(
  acct: PaperAccount,
  price: number,
  decision: Decision,
  rules: TradeRules,
): StepResult {
  if (acct.halted) return { account: acct };
  let a: PaperAccount = { ...acct, position: acct.position ? { ...acct.position } : null };

  // ---- Manage an open position -------------------------------------------
  if (a.position) {
    const pos = a.position;
    const r = rMultiple(pos, price);
    pos.peakR = Math.max(pos.peakR, r);

    // The ratchet: lock 3R the first time it's reached, then trail 2.5R behind the
    // peak. `lockedR` never decreases, so profit can't be handed back.
    if (pos.peakR >= RATCHET_TRIGGER_R) {
      const trailed = pos.peakR - RATCHET_TRAIL_R;
      pos.lockedR = Math.max(pos.lockedR, RATCHET_TRIGGER_R, trailed);
      const lockedPrice =
        pos.side === "long"
          ? pos.avgPrice + pos.lockedR * pos.riskPerShare
          : pos.avgPrice - pos.lockedR * pos.riskPerShare;
      pos.stopPrice =
        pos.side === "long"
          ? Math.max(pos.stopPrice, lockedPrice)
          : Math.min(pos.stopPrice, lockedPrice);
    }

    const stopHit = pos.side === "long" ? price <= pos.stopPrice : price >= pos.stopPrice;
    if (stopHit) {
      // Fill AT the stop, not at whatever the bar happened to close at.
      //
      // A resting stop order executes when the price touches the level; checking
      // only bar closes and then filling at the close books losses far larger than
      // 1R whenever price moves through the stop between samples. That would make
      // every R multiple, and the daily loss cap that assumes four 1R losses,
      // quietly wrong. Real fills can still slip past the stop in fast markets —
      // this models the intended order, not a worst case.
      const fill = pos.stopPrice;
      const pnl = unrealized(pos, fill);
      const achieved = rMultiple(pos, fill);
      const closed = applyHalt(closePosition(a, fill), rules);
      return {
        account: closed,
        trade: {
          id: mkId(),
          time: Date.now(),
          side: "stop",
          shares: pos.shares,
          price: fill,
          pnl,
          rMultiple: achieved,
          reason:
            pos.lockedR > 0
              ? `Ratchet exit at ${fill.toFixed(2)} — ${pos.lockedR.toFixed(1)}R locked in after peaking at ${pos.peakR.toFixed(1)}R`
              : `Stop-loss at ${fill.toFixed(2)} — the trade went against us, cut at 1R as planned`,
        },
      };
    }

    // A decisive signal the other way closes the trade early rather than waiting
    // for the stop; the thesis that opened it no longer holds.
    const opposite =
      (decision.signal === "long" && pos.side === "short") ||
      (decision.signal === "short" && pos.side === "long");
    if (opposite) {
      const pnl = unrealized(pos, price);
      const achieved = rMultiple(pos, price);
      const wasLong = pos.side === "long";
      const shares = pos.shares;
      a = applyHalt(closePosition(a, price), rules);
      return {
        account: a,
        trade: {
          id: mkId(),
          time: Date.now(),
          side: wasLong ? "sell" : "cover",
          shares,
          price,
          pnl,
          rMultiple: achieved,
          reason: `Signal flipped to ${decision.signal} (net ${decision.net.toFixed(2)}) — closing rather than holding a thesis that's gone`,
        },
      };
    }

    return { account: a };
  }

  // ---- Flat: consider opening --------------------------------------------
  if (decision.signal === "long" || decision.signal === "short") {
    const riskPerShare = decision.regime.atr * rules.atrStopMultiple;
    if (riskPerShare <= 0 || price <= 0) return { account: a };

    // Volatility-calibrated sizing, then capped by both the per-trade dollar limit
    // and the cash actually available.
    const bySize = rules.riskPerTrade / riskPerShare;
    const byExposure = Math.min(rules.maxPositionValue, available(a)) / price;
    const shares = Math.floor(Math.min(bySize, byExposure) * 10_000) / 10_000;
    if (shares <= 0) return { account: a };
    // The dollars genuinely on the line, which is often less than the risk budget:
    // when the per-trade exposure cap binds first, the position is smaller than the
    // risk model alone would allow. Reporting the budget instead would overstate it.
    const riskAmount = shares * riskPerShare;
    const cappedByExposure = byExposure < bySize;

    const side: Side = decision.signal;
    const stopPrice = side === "long" ? price - riskPerShare : price + riskPerShare;
    const targetPrice =
      side === "long"
        ? price + riskPerShare * RATCHET_TRIGGER_R
        : price - riskPerShare * RATCHET_TRIGGER_R;

    a.position = {
      side,
      shares,
      avgPrice: price,
      stopPrice,
      riskPerShare,
      peakR: 0,
      lockedR: 0,
      entryIndex: 0,
      entryTime: Date.now(),
      targetPrice,
      confluences: decision.confluences,
    };

    return {
      account: a,
      trade: {
        id: mkId(),
        time: Date.now(),
        side: side === "long" ? "buy" : "short",
        shares,
        price,
        stopPrice,
        targetPrice,
        riskAmount,
        confluences: decision.confluences,
        reason:
          `${side === "long" ? "Long" : "Short"} entry — ${decision.confluences.length} components agree. ` +
          `Risking ${fmt(riskAmount)} to make ${fmt(riskAmount * RATCHET_TRIGGER_R)} at the 3R target` +
          (cappedByExposure
            ? `, sized down by the ${fmt(rules.maxPositionValue)} per-trade cap.`
            : `.`),
      },
    };
  }

  return { account: a };
}

function fmt(n: number): string {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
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

/** The drawdown circuit breaker. Once tripped, nothing reopens until tomorrow. */
function applyHalt(a: PaperAccount, rules: TradeRules): PaperAccount {
  if (rules.dailyLossCap > 0 && a.dayLoss >= rules.dailyLossCap) {
    return {
      ...a,
      halted: true,
      haltReason: `Daily loss limit of ${fmt(rules.dailyLossCap)} reached. Trading is stopped for today — this is the circuit breaker doing its job, not a malfunction.`,
    };
  }
  return a;
}
