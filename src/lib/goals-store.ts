"use client";

import { useCallback, useEffect, useState } from "react";
import { GOALS, emergencyFundTarget } from "./mock-data";
import type { FinancialIntake, Goal } from "./types";

const STORAGE_KEY = "ia-goals";

export function useGoals() {
  const [goals, setGoals] = useState<Goal[]>(GOALS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setGoals(JSON.parse(raw));
    } catch {
      // fall back to seed
    }
    setLoaded(true);
  }, []);

  const write = (next: Goal[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    return next;
  };

  const add = useCallback((g: Goal) => setGoals((prev) => write([...prev, g])), []);
  const remove = useCallback((id: string) => setGoals((prev) => write(prev.filter((x) => x.id !== id))), []);
  // Earmark a dollar amount of the portfolio toward a goal (real allocation).
  const allocate = useCallback(
    (id: string, amount: number) =>
      setGoals((prev) => write(prev.map((g) => (g.id === id ? { ...g, currentAmount: Math.max(0, amount) } : g)))),
    [],
  );

  return { goals, loaded, add, remove, allocate };
}

export function horizonLabel(years: number): string {
  if (years <= 1) return "Short-term";
  if (years <= 3) return "1-3 years";
  if (years <= 7) return `${years} years`;
  return "Long-term";
}

export function makeGoal(name: string, targetAmount: number, years: number, currentAmount = 0): Goal {
  return {
    id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    targetAmount,
    currentAmount,
    targetDate: new Date(Date.now() + years * 365 * 86_400_000).toISOString(),
    timeHorizonLabel: years >= 8 ? `${years} years` : horizonLabel(years),
    linkedHoldingTickers: [],
  };
}

export interface RecommendedGoal {
  name: string;
  targetAmount: number;
  years: number;
  currentAmount: number;
  reason: string;
}

/** Goals Vestly suggests based on the user's actual situation — the "so you don't
 *  dump extra money in" hook: safety nets and debt come before open-ended investing. */
export function recommendedGoals(intake: FinancialIntake, existing: Goal[]): RecommendedGoal[] {
  const names = existing.map((g) => g.name.toLowerCase());
  const recs: RecommendedGoal[] = [];

  const efTarget = emergencyFundTarget(intake);
  if (intake.currentSavings < efTarget && !names.some((n) => n.includes("emergency"))) {
    recs.push({
      name: `${intake.emergencyFundTargetMonths}-month emergency fund`,
      targetAmount: Math.round(efTarget),
      years: 1,
      currentAmount: Math.round(intake.currentSavings),
      reason:
        "A cash cushion comes before investing — it's what lets you ride out a downturn without selling at the worst time.",
    });
  }

  const highDebt = intake.debts.find((d) => d.apr >= 8);
  if (highDebt && !names.some((n) => n.includes("pay off") || n.includes("debt"))) {
    recs.push({
      name: `Pay off ${highDebt.type.toLowerCase()}`,
      targetAmount: Math.round(highDebt.balance),
      years: 1,
      currentAmount: 0,
      reason: `At ${highDebt.apr}% APR, paying this down is a guaranteed return most investments can't reliably beat.`,
    });
  }

  if (!names.some((n) => n.includes("retire"))) {
    recs.push({
      name: "Retirement",
      targetAmount: 1_000_000,
      years: 30,
      currentAmount: Math.round(intake.existingInvestmentsValue || 0),
      reason:
        "The longest time horizon you have — small, steady contributions now compound into the biggest payoff later.",
    });
  }

  if (!names.some((n) => n.includes("house") || n.includes("home") || n.includes("down payment"))) {
    recs.push({
      name: "House down payment",
      targetAmount: 60_000,
      years: 5,
      currentAmount: 0,
      reason: "A medium-term goal — we'd steer new contributions toward steadier holdings as the date nears.",
    });
  }

  return recs.slice(0, 3);
}
