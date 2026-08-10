"use client";

import { useCallback, useEffect, useState } from "react";
import { emergencyFundTarget } from "./mock-data";
import { formatCurrency } from "./format";
import { markLocalChange } from "./auth/local-state";
import type { FinancialIntake, Goal } from "./types";

const STORAGE_KEY = "ia-goals";

/**
 * The goal list starts EMPTY and only ever contains goals the user added.
 *
 * Seeding it with plausible-sounding goals (a house deposit, a retirement number)
 * meant the app reported progress toward targets the user never set — invented
 * numbers presented as their financial life. Vestly suggests goals (see
 * `recommendedGoals`), but suggesting is a card the user has to accept.
 */
export function useGoals() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const all = (parsed as Goal[]).map(migrate);
          // Goals the app suggested for itself are cleared out once, here rather than
          // only at the suggestion source: they were already accepted into the saved
          // list, and they sync back down from the profile on the next sign-in.
          const kept = all.filter((g) => !wasAutoSuggested(g));
          setGoals(kept);
          if (kept.length !== all.length) {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
              markLocalChange();
            } catch {
              /* ignore */
            }
          }
        }
      }
    } catch {
      // A corrupt blob is treated as "no goals" rather than crashing the page.
    }
    setLoaded(true);
  }, []);

  const write = (next: Goal[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      markLocalChange();
    } catch {
      /* ignore */
    }
    return next;
  };

  const add = useCallback((g: Goal) => setGoals((prev) => write([...prev, g])), []);
  const remove = useCallback(
    (id: string) => setGoals((prev) => write(prev.filter((x) => x.id !== id))),
    [],
  );
  const update = useCallback(
    (id: string, patch: Partial<Goal>) =>
      setGoals((prev) => write(prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))),
    [],
  );
  /** Change what share of the portfolio is earmarked for this goal. */
  const setAllocation = useCallback(
    (id: string, pct: number) =>
      setGoals((prev) =>
        write(
          prev.map((g) =>
            g.id === id ? { ...g, allocationPct: Math.max(0, Math.min(100, pct)) } : g,
          ),
        ),
      ),
    [],
  );

  return { goals, loaded, add, remove, update, setAllocation };
}

/** Goals saved before allocation percentages existed get an even split on read. */
function migrate(g: Goal): Goal {
  return typeof g.allocationPct === "number" ? g : { ...g, allocationPct: undefined };
}

// ---------------------------------------------------------------------------
// Allocation — how much of the real portfolio each goal is earmarked
// ---------------------------------------------------------------------------

export interface GoalProgress {
  goal: Goal;
  /** Share of total portfolio value earmarked for this goal. */
  pct: number;
  /** Dollars that share is currently worth. */
  allocated: number;
  /** How far that gets toward the goal's target, 0-100. */
  progressPct: number;
  /** Dollars still needed. */
  remaining: number;
  /** Months left until the target date, floored at 0. */
  monthsLeft: number;
  /** What they'd have to add each month to close the gap on time. */
  monthlyNeeded: number;
}

/**
 * Turns the goal list into progress bars against the portfolio's actual value.
 *
 * Each goal carries an explicit share of the portfolio — "retirement is 30% of what
 * I own, the vacation fund is 5%" — so progress is a real claim on real money
 * rather than a number that drifts whenever another goal's target changes. Goals
 * that have never been given a share fall back to an even split of whatever
 * percentage is still unclaimed, so a freshly-added goal isn't stuck at zero.
 */
export function goalProgress(goals: Goal[], portfolioValue: number): GoalProgress[] {
  // Only goals with no share CHOSEN get the even split. Testing truthiness instead
  // swept in the ones set to 0 on purpose, so the emergency fund — a cash goal,
  // earmarked 0% by design — was handed the entire portfolio and then reported how
  // far short of itself it was.
  const isSet = (g: Goal) => typeof g.allocationPct === "number";
  const claimed = goals.reduce((s, g) => s + (isSet(g) ? (g.allocationPct as number) : 0), 0);
  const unset = goals.filter((g) => !isSet(g));
  const spare = Math.max(0, 100 - claimed);
  const evenShare = unset.length > 0 ? spare / unset.length : 0;

  return goals.map((goal) => {
    const pct = isSet(goal) ? (goal.allocationPct as number) : evenShare;
    const allocated = (portfolioValue * pct) / 100;
    const progressPct =
      goal.targetAmount > 0 ? Math.min(100, (allocated / goal.targetAmount) * 100) : 0;
    const remaining = Math.max(0, goal.targetAmount - allocated);
    const monthsLeft = Math.max(
      0,
      Math.round((new Date(goal.targetDate).getTime() - Date.now()) / (30.44 * 86_400_000)),
    );
    return {
      goal,
      pct,
      allocated,
      progressPct,
      remaining,
      monthsLeft,
      monthlyNeeded: monthsLeft > 0 ? remaining / monthsLeft : remaining,
    };
  });
}

/**
 * The sentence under a goal's slider, in plain words.
 *
 * It used to open with "At this share of your portfolio you'd need…", which asks the
 * reader to hold the slider, the portfolio total and the target in their head at once
 * before the sentence resolves — and said nothing meaningful at all on a goal
 * earmarked 0%, where there is no share. Each case now makes one point: how far off
 * you are, and what it would take per month to close that.
 *
 * Built as a string rather than as text interleaved with JSX expressions, which is
 * how "$9,635" and "to go" ended up printed with no space between them.
 */
export function progressNote(p: GoalProgress): string {
  if (p.remaining <= 0) {
    return `Fully funded — ${formatCurrency(p.allocated)} is earmarked for this, against a target of ${formatCurrency(p.goal.targetAmount)}.`;
  }

  const short = `You're ${formatCurrency(p.remaining)} short of this goal.`;
  if (p.monthsLeft <= 0) return `${short} The target date has already passed.`;

  const pace =
    `Putting aside about ${formatCurrency(p.monthlyNeeded)} a month for the next ` +
    `${p.monthsLeft} ${p.monthsLeft === 1 ? "month" : "months"} would close the gap, ` +
    `before any growth.`;

  // A 0% goal is one nothing is set aside for. The emergency fund is deliberately
  // this: it's cash you hold, not something the investment portfolio funds.
  if (p.pct < 0.5) {
    return `${short} None of your portfolio is earmarked for it, so it's funded from cash you save. ${pace}`;
  }
  return `${short} ${pace}`;
}

/** Total percentage of the portfolio spoken for. Over 100 means over-committed. */
export function totalAllocated(goals: Goal[]): number {
  return goals.reduce((s, g) => s + (typeof g.allocationPct === "number" ? g.allocationPct : 0), 0);
}

// ---------------------------------------------------------------------------
// Creating goals
// ---------------------------------------------------------------------------

export function horizonLabel(years: number): string {
  if (years <= 1) return "Short-term";
  if (years <= 3) return "1-3 years";
  if (years <= 7) return `${years} years`;
  return "Long-term";
}

export function makeGoal(
  name: string,
  targetAmount: number,
  years: number,
  allocationPct = 0,
): Goal {
  return {
    id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    targetAmount,
    currentAmount: 0,
    allocationPct: Math.max(0, Math.min(100, allocationPct)),
    targetDate: new Date(Date.now() + years * 365 * 86_400_000).toISOString(),
    timeHorizonLabel: years >= 8 ? `${years} years` : horizonLabel(years),
    linkedHoldingTickers: [],
  };
}

export interface RecommendedGoal {
  name: string;
  targetAmount: number;
  years: number;
  allocationPct: number;
  reason: string;
}

/**
 * The one goal Vestly suggests: an emergency fund.
 *
 * It used to suggest three — a debt payoff and a retirement number as well — and
 * both were guesses dressed as advice. The retirement target in particular was a
 * compounded projection off a single horizon answer, which is a very confident number
 * to put in front of someone who never asked for it. The emergency fund is different
 * in kind: the target is months of expenses the user typed in themselves, and it's
 * arithmetic rather than a forecast.
 *
 * Nothing is added to the user's goals until they press the button on the card.
 */
export function recommendedGoals(intake: FinancialIntake, existing: Goal[]): RecommendedGoal[] {
  const names = existing.map((g) => g.name.toLowerCase());
  if (names.some((n) => n.includes("emergency"))) return [];

  const efTarget = emergencyFundTarget(intake);
  if (efTarget <= 0 || intake.currentSavings >= efTarget) return [];

  return [
    {
      name: `${intake.emergencyFundTargetMonths}-month emergency fund`,
      targetAmount: Math.round(efTarget),
      years: 1,
      // Cash goal — it isn't funded out of the investment portfolio at all.
      allocationPct: 0,
      reason:
        "A cash cushion comes before investing — it's what lets you ride out a downturn without selling at the worst time.",
    },
  ];
}

/**
 * Names the app used to suggest on its own. Anything matching is cleared out on load.
 *
 * Narrow on purpose: it removes only the two shapes this app generated, so a goal the
 * user typed themselves survives even if it happens to be about retirement.
 */
const RETIRED_SUGGESTIONS = [/^retirement$/i, /^pay off /i];

function wasAutoSuggested(goal: Goal): boolean {
  return RETIRED_SUGGESTIONS.some((re) => re.test(goal.name.trim()));
}
