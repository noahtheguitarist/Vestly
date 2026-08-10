"use client";

// Turns the user's own state into the weekly email.
//
// This runs on the CLIENT, which looks odd for an email and isn't: the portfolio,
// the day-trading book and the recorded value history all live in localStorage, so
// the browser is the only place that knows what this person's numbers actually are.
// The preview used to be rendered on the server from the sample data instead, which
// is why it greeted everyone as Alex and reported a portfolio of $50,406 no matter
// what they held.

import { buildSummary } from "./portfolio-summary";
import { priceFor, type PortfolioData } from "./portfolio-store";
import type { DayTradingBook } from "./trading/book";
import type { ValuePoint } from "./value-history";
import type { EmailChange, WeeklyEmailData } from "./email-template";
import type { UserProfile } from "./types";

/** A goal, in the shape the email wants it. */
export interface EmailGoal {
  name: string;
  currentAmount: number;
  targetAmount: number;
  timeHorizonLabel: string;
}

export interface WeeklyEmailInputs {
  profile: UserProfile;
  portfolio: PortfolioData;
  book: DayTradingBook;
  history: ValuePoint[];
  /** S&P 500 change over the past week, in percent. */
  benchmarkWeekPct: number;
  /** The goal to feature, if the user has set one. */
  goal?: EmailGoal;
}

function toChange(c: { dollar: number; pct: number; available: boolean }): EmailChange {
  return { dollar: c.dollar, pct: c.pct, available: c.available };
}

export function buildWeeklyEmail(inputs: WeeklyEmailInputs): WeeklyEmailData {
  const { profile, portfolio, book, history, benchmarkWeekPct, goal } = inputs;

  const overall = buildSummary({ scope: "overall", portfolio, book, history });
  const longTerm = buildSummary({ scope: "longterm", portfolio, book, history });
  const shortTerm = buildSummary({ scope: "daytrading", portfolio, book, history });

  // Deliberately the largest holding since purchase, not the biggest weekly mover:
  // a holding's own week needs a per-ticker price history the client doesn't keep,
  // and a figure labelled "this week" had better be one. Gain against cost basis is
  // exactly knowable from what's stored, and carries the same reassurance.
  const largest = [...portfolio.holdings].sort(
    (a, b) => priceFor(b) * b.shares - priceFor(a) * a.shares,
  )[0];

  return {
    name: profile.name ?? "",
    portfolioValue: overall.total,
    week: toChange(overall.returns["1W"]),
    month: toChange(overall.returns["1M"]),
    allTime: toChange(overall.returns.ALL),
    benchmarkWeekPct,
    longTerm: { value: longTerm.total },
    shortTerm: {
      value: shortTerm.total,
      week: toChange(shortTerm.returns["1W"]),
      month: toChange(shortTerm.returns["1M"]),
      allTime: toChange(shortTerm.returns.ALL),
    },
    highlight: largest?.whyRecommended
      ? {
          ticker: largest.ticker,
          pct:
            largest.costBasis > 0
              ? ((priceFor(largest) - largest.costBasis) / largest.costBasis) * 100
              : 0,
          why: largest.whyRecommended,
        }
      : undefined,
    goal:
      goal && goal.targetAmount > 0
        ? {
            name: goal.name,
            pct: (goal.currentAmount / goal.targetAmount) * 100,
            horizon: goal.timeHorizonLabel,
          }
        : undefined,
  };
}
