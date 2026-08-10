"use client";

// The day-trading book: how much capital the bot is allowed to touch, how much of
// it can ride on any single trade, what happens to profits, and when trading stops.
//
// Two rules shape the whole design:
//
//   1. Profits leave the table. Money made during the month is swept out to cash on
//      the dashboard rather than recycled into more trades. Compounding an active
//      strategy inside the same month is how a good week turns into a bad month.
//   2. Next month may reuse about half of last month's profit. That way the account
//      can still grow, but at least half of every winning month is permanently banked.

import { useCallback, useEffect, useState } from "react";
import { recordContribution } from "../value-history";
import { markLocalChange } from "../auth/local-state";

const STORAGE_KEY = "ia-daytrading-book";
const CONFIG_KEY = "ia-daytrading";

/** Share of last month's profit that may be added to this month's budget. */
const PROFIT_CARRY_SHARE = 0.5;
/** Trading halts for the day once this share of the monthly budget is lost. */
export const DAILY_LOSS_CAP_PCT = 8;
/** Trading halts for the month at this share — the drawdown circuit breaker. */
export const MONTHLY_LOSS_CAP_PCT = 25;

export interface DayTradingBook {
  /** "2026-07" — used to detect a month rollover. */
  monthKey: string;
  /** Allocation from the onboarding split, plus any carried profit. */
  monthlyBudget: number;
  /** Percentage of the monthly budget allowed on one position. */
  maxPerTradePct: number;
  /** Cash currently inside the day-trading account. */
  equity: number;
  /** What `equity` started the month at, for month-to-date maths. */
  startingEquity: number;
  /** Profit swept out to the dashboard, all-time. */
  sweptToCash: number;
  /** Realized profit from the previous month, half of which may be carried. */
  lastMonthProfit: number;
  /**
   * Every closed trade's P&L, summed, all-time.
   *
   * The month-to-date figures can't stand in for this: `dailyPnl` is cleared on
   * rollover and `startingEquity` is reset, so a month that ended down left no trace
   * and the dashboard's all-time number silently improved. This one only ever has
   * trades added to it.
   */
  realizedAllTime: number;
  /** Realized P&L per day this month, keyed YYYY-MM-DD. */
  dailyPnl: Record<string, number>;
  /** Date the daily circuit breaker last tripped. */
  haltedDate: string | null;
  /**
   * Total budget ever moved into this account, booked as contributions on the
   * dashboard. Kept here rather than derived so reconciliation is idempotent: the
   * book is loaded on every mount, and re-recording the budget each time would
   * report the same deposit as a fresh one over and over.
   */
  contributed: number;
}

export function monthKeyOf(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function dayKeyOf(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function readConfig(): { monthlyBudget: number; riskScore: number } {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const v = JSON.parse(raw);
      return {
        monthlyBudget: Number(v.monthlyBudget ?? v.capital ?? 0) || 0,
        riskScore: Number(v.riskScore ?? 6),
      };
    }
  } catch {
    /* fall through */
  }
  return { monthlyBudget: 0, riskScore: 6 };
}

export function emptyBook(monthlyBudget = 0, riskScore = 6): DayTradingBook {
  return {
    monthKey: monthKeyOf(),
    monthlyBudget,
    maxPerTradePct: recommendedMaxPerTrade(riskScore).pct,
    equity: monthlyBudget,
    startingEquity: monthlyBudget,
    sweptToCash: 0,
    lastMonthProfit: 0,
    realizedAllTime: 0,
    dailyPnl: {},
    haltedDate: null,
    contributed: 0,
  };
}

/**
 * Books any budget that has arrived without going through `setMonthlyBudget` —
 * onboarding writing the config, or a month rollover — as a contribution.
 *
 * Runs on load, and is safe to run repeatedly: only the difference between the
 * current budget and what has already been booked is ever recorded.
 */
function reconcileContributions(book: DayTradingBook): DayTradingBook {
  const booked = book.contributed ?? 0;
  const delta = book.monthlyBudget - booked;
  if (Math.abs(delta) < 0.005) return { ...book, contributed: booked };
  recordContribution(delta);
  return { ...book, contributed: book.monthlyBudget };
}

/**
 * Rolls the book into a new month: last month's realized profit is banked, half of
 * it is added back to the fresh budget, and the daily halt clears.
 */
function rollMonth(book: DayTradingBook, budget: number): DayTradingBook {
  const realized = Object.values(book.dailyPnl).reduce((s, v) => s + v, 0);
  const carry = realized > 0 ? Math.round(realized * PROFIT_CARRY_SHARE) : 0;
  const newBudget = Math.max(0, budget + carry);
  return {
    ...book,
    monthKey: monthKeyOf(),
    monthlyBudget: newBudget,
    equity: newBudget,
    startingEquity: newBudget,
    lastMonthProfit: realized,
    dailyPnl: {},
    haltedDate: null,
  };
}

function load(): DayTradingBook {
  const config = readConfig();
  let book: DayTradingBook;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    book = raw ? (JSON.parse(raw) as DayTradingBook) : emptyBook(config.monthlyBudget, config.riskScore);
  } catch {
    book = emptyBook(config.monthlyBudget, config.riskScore);
  }
  // Books written before all-time P&L was tracked: reconstruct what's reconstructible
  // — profit swept out, less this month's drawdown — and carry on from there.
  if (typeof book.realizedAllTime !== "number") {
    book = {
      ...book,
      realizedAllTime:
        (book.sweptToCash ?? 0) - Math.max(0, (book.startingEquity ?? 0) - (book.equity ?? 0)),
    };
  }
  if (book.monthKey !== monthKeyOf()) book = rollMonth(book, config.monthlyBudget);
  // A budget change in onboarding/settings takes effect immediately.
  if (config.monthlyBudget > 0 && book.monthlyBudget === 0) {
    book = { ...book, monthlyBudget: config.monthlyBudget, equity: config.monthlyBudget, startingEquity: config.monthlyBudget };
  }
  return reconcileContributions(book);
}

function save(book: DayTradingBook): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(book));
    markLocalChange();
  } catch {
    /* non-critical */
  }
}

// ---------------------------------------------------------------------------
// Derived numbers
// ---------------------------------------------------------------------------

export function realizedThisMonth(book: DayTradingBook): number {
  return Object.values(book.dailyPnl).reduce((s, v) => s + v, 0);
}

export function realizedToday(book: DayTradingBook): number {
  return book.dailyPnl[dayKeyOf()] ?? 0;
}

export function maxPositionValue(book: DayTradingBook): number {
  return Math.round((book.monthlyBudget * book.maxPerTradePct) / 100);
}

export function dailyLossCap(book: DayTradingBook): number {
  return Math.round((book.monthlyBudget * DAILY_LOSS_CAP_PCT) / 100);
}

export function monthlyLossCap(book: DayTradingBook): number {
  return Math.round((book.monthlyBudget * MONTHLY_LOSS_CAP_PCT) / 100);
}

export type HaltReason = "daily" | "monthly" | null;

/** Whether the bot is allowed to open new positions right now, and why not. */
export function haltState(book: DayTradingBook): { halted: boolean; reason: HaltReason } {
  if (book.haltedDate === dayKeyOf()) return { halted: true, reason: "daily" };
  if (realizedToday(book) <= -dailyLossCap(book)) return { halted: true, reason: "daily" };
  if (realizedThisMonth(book) <= -monthlyLossCap(book)) return { halted: true, reason: "monthly" };
  return { halted: false, reason: null };
}

// ---------------------------------------------------------------------------
// Per-trade sizing options
// ---------------------------------------------------------------------------

export interface SizingOption {
  pct: number;
  label: string;
  why: string;
  tone: "safer" | "recommended" | "bolder";
}

export function sizingOptions(book: DayTradingBook, riskScore: number): SizingOption[] {
  const rec = recommendedMaxPerTrade(riskScore).pct;
  const budget = book.monthlyBudget;
  const dollars = (pct: number) => Math.round((budget * pct) / 100);

  const base: Array<Omit<SizingOption, "tone">> = [
    {
      pct: 25,
      label: `A quarter · ${fmt(dollars(25))}`,
      why: "Four bad trades in a row would still leave most of the month's budget intact. The slowest to grow, the hardest to blow up.",
    },
    {
      pct: 33,
      label: `A third · ${fmt(dollars(33))}`,
      why: "The middle path — big enough for a good trade to matter, small enough that one bad one isn't the month.",
    },
    {
      pct: 50,
      label: `A half · ${fmt(dollars(50))}`,
      why: "Only two positions' worth of room. A single bad day can take a serious bite, so this suits a higher risk tolerance only.",
    },
  ];

  return base.map((o) => ({
    ...o,
    tone: o.pct === rec ? "recommended" : o.pct < rec ? "safer" : "bolder",
  }));
}

export function recommendedMaxPerTrade(riskScore: number): { pct: number; why: string } {
  if (riskScore <= 4) {
    return {
      pct: 25,
      why: "Your risk profile is on the cautious side, so we cap any single trade at a quarter of the month's budget — four losing trades in a row still wouldn't wipe out the month.",
    };
  }
  if (riskScore <= 7) {
    return {
      pct: 33,
      why: "At your risk level a third per trade is the sweet spot: enough size that a winning trade moves the needle, while three positions' worth of room keeps one bad call survivable.",
    };
  }
  return {
    pct: 50,
    why: "Your higher risk tolerance supports half the month's budget per trade. It concentrates the upside — and means two bad trades use up the month's room.",
  };
}

function fmt(n: number): string {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useDayTradingBook() {
  const [book, setBook] = useState<DayTradingBook>(() => emptyBook());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const b = load();
    setBook(b);
    save(b);
    setLoaded(true);
  }, []);

  const persist = useCallback((next: DayTradingBook) => {
    setBook(next);
    save(next);
  }, []);

  const setMaxPerTradePct = useCallback(
    (pct: number) => {
      setBook((prev) => {
        const next = { ...prev, maxPerTradePct: pct };
        save(next);
        return next;
      });
    },
    [],
  );

  /**
   * Books a closed trade. Losses come out of the account's working capital; profits
   * are swept out to cash immediately, so the bot never trades with winnings it made
   * earlier the same month.
   */
  const recordClosedTrade = useCallback((pnl: number) => {
    setBook((prev) => {
      const day = dayKeyOf();
      const dailyPnl = { ...prev.dailyPnl, [day]: (prev.dailyPnl[day] ?? 0) + pnl };
      const next: DayTradingBook = {
        ...prev,
        dailyPnl,
        equity: pnl < 0 ? prev.equity + pnl : prev.equity,
        sweptToCash: pnl > 0 ? prev.sweptToCash + pnl : prev.sweptToCash,
        realizedAllTime: (prev.realizedAllTime ?? 0) + pnl,
      };
      const todayPnl = dailyPnl[day];
      if (todayPnl <= -Math.round((prev.monthlyBudget * DAILY_LOSS_CAP_PCT) / 100)) {
        next.haltedDate = day;
      }
      save(next);
      return next;
    });
  }, []);

  /** Manual pause is separate from the circuit breaker; this clears the breaker. */
  const resumeToday = useCallback(() => {
    setBook((prev) => {
      const next = { ...prev, haltedDate: null };
      save(next);
      return next;
    });
  }, []);

  const setMonthlyBudget = useCallback((budget: number) => {
    setBook((prev) => {
      const delta = budget - prev.monthlyBudget;
      // Funding the trading account is money in, not money made. Without this the
      // dashboard would read a new budget as a same-day profit of that size.
      if (delta !== 0) recordContribution(delta);
      const next = {
        ...prev,
        monthlyBudget: budget,
        equity: Math.max(0, prev.equity + delta),
        startingEquity: budget,
        contributed: (prev.contributed ?? 0) + delta,
      };
      save(next);
      return next;
    });
  }, []);

  return {
    book,
    loaded,
    persist,
    setMaxPerTradePct,
    setMonthlyBudget,
    recordClosedTrade,
    resumeToday,
  };
}
