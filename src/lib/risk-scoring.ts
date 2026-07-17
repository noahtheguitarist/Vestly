import type { FinancialIntake } from "./types";
import { emergencyFundTarget } from "./mock-data";

/**
 * Defaults to the LOWEST score consistent with the data (per product spec §4):
 * time horizon sets a ceiling, then stated tolerance and income stability can
 * only pull it down further (tolerance never overrides a short time horizon),
 * and a missing emergency fund caps everything at a conservative score
 * regardless of stated risk appetite.
 */
export function computeRiskScore(intake: FinancialIntake): number {
  let horizonScore: number;
  if (intake.timeHorizonYears <= 2) horizonScore = 1;
  else if (intake.timeHorizonYears <= 5) horizonScore = 3;
  else if (intake.timeHorizonYears <= 10) horizonScore = 5;
  else if (intake.timeHorizonYears <= 20) horizonScore = 7;
  else horizonScore = 9;

  const toleranceAdj = { low: -2, medium: 0, high: 1 }[intake.statedRiskTolerance];
  const stabilityAdj = { unstable: -2, "somewhat stable": -1, stable: 0 }[intake.incomeStability];

  let score = horizonScore + toleranceAdj + stabilityAdj;

  const efTarget = emergencyFundTarget(intake);
  const emergencyFundFunded = intake.currentSavings >= efTarget;
  if (!emergencyFundFunded) {
    score = Math.min(score, 3);
  }

  const hasHighInterestDebt = intake.debts.some((d) => d.apr >= 8);
  if (hasHighInterestDebt) {
    score = Math.min(score, 3);
  }

  return Math.max(1, Math.min(10, Math.round(score)));
}
