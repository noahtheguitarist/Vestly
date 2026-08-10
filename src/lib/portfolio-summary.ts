"use client";

// Combines the long-term portfolio and the day-trading book into the single view of
// net worth the dashboard shows:
//
//   total = long-term holdings + uninvested cash + day-trading capital at work
//           + day-trading profits already swept to cash
//
// The same shape is reused for the Day trading and Long-term scopes, so the three
// dashboard buttons swap the numbers without swapping the layout.

import { holdingsValue, longTermGain, type PortfolioData } from "./portfolio-store";
import {
  realizedThisMonth,
  realizedToday,
  type DayTradingBook,
} from "./trading/book";
import { gainOver, type Period, type PeriodChange, type ValuePoint } from "./value-history";

export type Scope = "overall" | "daytrading" | "longterm";

export const SCOPE_LABELS: Record<Scope, string> = {
  overall: "Overall",
  daytrading: "Day trading",
  longterm: "Long-term",
};

export interface Slice {
  key: string;
  label: string;
  value: number;
  pct: number;
  /** CSS custom property name for the series color. */
  color: string;
  hint: string;
}

export interface Summary {
  scope: Scope;
  total: number;
  slices: Slice[];
  /** Money made, per period. */
  returns: Record<Period, PeriodChange>;
  /** All-time gain measured against what was actually paid for what's held. */
  costBasisGain: { dollar: number; pct: number; available: boolean };
  /** Money made all-time, in this scope. Exact — no snapshot history involved. */
  gain: number;
  /** What that gain was made on: the scope's value with its gains stripped out. */
  principal: number;
  parts: {
    longTermHoldings: number;
    cashUninvested: number;
    dayTradingActive: number;
    dayTradingProfits: number;
  };
}

/**
 * Money made all-time, per scope, computed from things that are exactly knowable:
 * cost basis against current value, and the P&L of trades that actually closed.
 *
 * Nothing here consults the record of deposits, which is the entire point — see the
 * note at the top of `value-history.ts`. Cash that has been paid in but not invested
 * is neither a gain nor a loss, so funding the account moves `total` and leaves this
 * at zero.
 */
function gainFor(scope: Scope, portfolio: PortfolioData, book: DayTradingBook): number {
  const dayTrading = book.realizedAllTime ?? 0;
  if (scope === "daytrading") return dayTrading;
  if (scope === "longterm") return longTermGain(portfolio);
  return longTermGain(portfolio) + dayTrading;
}

export function buildSummary(opts: {
  scope: Scope;
  portfolio: PortfolioData;
  book: DayTradingBook;
  history: ValuePoint[];
}): Summary {
  const { scope, portfolio, book, history } = opts;

  const longTermHoldings = holdingsValue(portfolio);
  const cashUninvested = portfolio.cash;
  const dayTradingActive = Math.max(0, book.equity);
  const dayTradingProfits = book.sweptToCash;

  const parts = { longTermHoldings, cashUninvested, dayTradingActive, dayTradingProfits };

  const allSlices: Slice[] = [
    {
      key: "longTerm",
      label: "Long-term portfolio",
      value: longTermHoldings,
      pct: 0,
      color: "--series-1",
      hint: "Stocks, ETFs and bond funds you're holding for the long run.",
    },
    {
      key: "cash",
      label: "Cash uninvested",
      value: cashUninvested,
      pct: 0,
      color: "--series-4",
      hint: "Money in the account that hasn't been put to work yet.",
    },
    {
      key: "dtActive",
      label: "Active day trading",
      value: dayTradingActive,
      pct: 0,
      color: "--series-2",
      hint: "Capital the bot is allowed to trade with this month.",
    },
    {
      key: "dtProfits",
      label: "Day-trading profits",
      value: dayTradingProfits,
      pct: 0,
      color: "--series-5",
      hint: "Profit the bot has banked and swept out — it isn't traded again this month.",
    },
  ];

  const keep: Record<Scope, string[]> = {
    overall: ["longTerm", "cash", "dtActive", "dtProfits"],
    daytrading: ["dtActive", "dtProfits"],
    longterm: ["longTerm", "cash"],
  };

  const slices = allSlices.filter((s) => keep[scope].includes(s.key));
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  for (const s of slices) s.pct = total > 0 ? (s.value / total) * 100 : 0;

  const gain = gainFor(scope, portfolio, book);
  // total = principal + gain, by definition, so this is what the money made was made
  // on. Dividing by it gives the percentage the dashboard is read as: how much what
  // you put in has grown.
  const principal = Math.max(0, total - gain);

  return {
    scope,
    total,
    // Half a cent, not zero: dividing a plan into fractional shares leaves
    // floating-point dust behind (cash of 2e-13), and `> 0` let that through as a
    // phantom "$0 · 0%" slice with its own wedge in the donut.
    slices: slices.filter((s) => s.value >= 0.005),
    returns: returnsFor(scope, book, history, principal, gain),
    costBasisGain: costBasisGainFor(scope, portfolio, book),
    gain,
    principal,
    parts,
  };
}

/**
 * Day-trading returns are exact — every closed trade is booked to a date. Long-term
 * and overall shorter periods come from recorded daily snapshots of the gain, so they
 * read "not enough history yet" until the app has been open across the period in
 * question. All time never does: it's the current gain, which is known outright.
 */
function returnsFor(
  scope: Scope,
  book: DayTradingBook,
  history: ValuePoint[],
  principal: number,
  gain: number,
): Record<Period, PeriodChange> {
  if (scope === "daytrading") {
    const base = principal || book.monthlyBudget || 1;
    // Realized P&L is already money made — the budget that funded it was never
    // counted as a gain, so there is nothing to subtract here.
    const mk = (dollar: number, available = true): PeriodChange => ({
      dollar,
      pct: (dollar / base) * 100,
      available,
    });
    return {
      "1D": mk(realizedToday(book)),
      "1W": mk(sumRecentDays(book, 7)),
      "1M": mk(realizedThisMonth(book)),
      "1Y": mk(realizedThisMonth(book) + book.lastMonthProfit),
      ALL: mk(gain),
    };
  }

  const key = scope === "longterm" ? "lg" : "g";
  return {
    "1D": gainOver(history, "1D", key, principal, gain),
    "1W": gainOver(history, "1W", key, principal, gain),
    "1M": gainOver(history, "1M", key, principal, gain),
    "1Y": gainOver(history, "1Y", key, principal, gain),
    // Straight from the exact figure rather than from a baseline snapshot, so a
    // brand-new account reports $0 rather than whatever the first snapshot happened
    // to catch.
    ALL: { dollar: gain, pct: principal > 0 ? (gain / principal) * 100 : 0, available: true },
  };
}

function sumRecentDays(book: DayTradingBook, days: number): number {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const key = cutoff.toISOString().slice(0, 10);
  return Object.entries(book.dailyPnl)
    .filter(([d]) => d >= key)
    .reduce((s, [, v]) => s + v, 0);
}

function costBasisGainFor(scope: Scope, portfolio: PortfolioData, book: DayTradingBook) {
  if (scope === "daytrading") {
    const net = book.realizedAllTime ?? 0;
    return {
      dollar: net,
      pct: book.startingEquity > 0 ? (net / book.startingEquity) * 100 : 0,
      available: book.startingEquity > 0,
    };
  }
  const cost = portfolio.holdings.reduce((s, h) => s + h.costBasis * h.shares, 0);
  const value = holdingsValue(portfolio);
  const dollar = value - cost;
  return { dollar, pct: cost > 0 ? (dollar / cost) * 100 : 0, available: cost > 0 };
}
