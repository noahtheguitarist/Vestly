import type { FinancialIntake } from "./types";
import { emergencyFundTarget } from "./mock-data";

/**
 * Stated risk tolerance is the anchor — what the user picked is what they see:
 * low = 4, medium = 6, high = 8. Time horizon and income stability nudge it a
 * point or two either way, because a 2-year horizon really does argue for less
 * risk than a 30-year one even at the same stated comfort level.
 *
 * Note this deliberately no longer silently clamps the score when the emergency
 * fund is short or high-interest debt exists. That guard still exists — but it
 * belongs in `safeToInvest`, which zeroes out the *amount*. Rewriting the risk
 * number instead made the profile disagree with what the user just selected.
 */
const TOLERANCE_BASE: Record<FinancialIntake["statedRiskTolerance"], number> = {
  low: 4,
  medium: 6,
  high: 8,
};

export function computeRiskScore(intake: FinancialIntake): number {
  let score = TOLERANCE_BASE[intake.statedRiskTolerance];

  // Horizon: money needed soon can't ride out a drawdown.
  if (intake.timeHorizonYears <= 2) score -= 2;
  else if (intake.timeHorizonYears <= 5) score -= 1;
  else if (intake.timeHorizonYears >= 15) score += 1;

  // Unstable income means you're likelier to need to sell at a bad moment.
  if (intake.incomeStability === "unstable") score -= 1;

  return clampRisk(score);
}

export function clampRisk(score: number): number {
  return Math.max(1, Math.min(10, Math.round(score)));
}

/** True when the basics aren't covered yet — surfaced as a warning, not a score change. */
export function riskGuards(intake: FinancialIntake): string[] {
  const guards: string[] = [];
  if (intake.currentSavings < emergencyFundTarget(intake)) {
    guards.push("emergency fund not fully funded");
  }
  if (intake.debts.some((d) => d.apr >= 8)) {
    guards.push("high-interest debt outstanding");
  }
  return guards;
}

// ---------------------------------------------------------------------------
// What a risk factor actually means
// ---------------------------------------------------------------------------

export interface RiskFactorProfile {
  score: number;
  label: string;
  /** Annualized return the mix is built to aim for. */
  targetReturnPct: number;
  /** Rough odds of finishing a full market cycle at or above expectations. */
  confidencePct: [number, number];
  /** Worst peak-to-trough drop a user should be prepared to sit through. */
  typicalDrawdownPct: number;
  blurb: string;
}

/**
 * Anchored to the two reference points in the product spec: risk 4 aims for ~12%
 * a year with ~95% confidence, risk 8 aims for ~25% with 60-70% confidence.
 * Higher targets are not free — the confidence band widens and the expected
 * drawdown deepens, which is exactly the trade-off the slider should make visible.
 */
export const RISK_FACTORS: RiskFactorProfile[] = [
  {
    score: 1,
    label: "Capital preservation",
    targetReturnPct: 4,
    confidencePct: [98, 99],
    typicalDrawdownPct: 3,
    blurb: "Almost entirely bonds and cash equivalents. You're protecting what you have, not growing it.",
  },
  {
    score: 2,
    label: "Very conservative",
    targetReturnPct: 6,
    confidencePct: [97, 99],
    typicalDrawdownPct: 6,
    blurb: "Mostly bonds with a small stock sleeve. Losses should be shallow and short-lived.",
  },
  {
    score: 3,
    label: "Conservative",
    targetReturnPct: 9,
    confidencePct: [95, 97],
    typicalDrawdownPct: 10,
    blurb: "A bond-heavy blend that still participates when markets rise.",
  },
  {
    score: 4,
    label: "Moderately conservative",
    targetReturnPct: 12,
    confidencePct: [93, 95],
    typicalDrawdownPct: 15,
    blurb: "Aims for about 12% a year with high confidence — steady, broadly diversified, few surprises.",
  },
  {
    score: 5,
    label: "Balanced",
    targetReturnPct: 15,
    confidencePct: [88, 92],
    typicalDrawdownPct: 20,
    blurb: "An even split between growth and ballast. The classic all-weather middle ground.",
  },
  {
    score: 6,
    label: "Balanced growth",
    targetReturnPct: 17,
    confidencePct: [83, 88],
    typicalDrawdownPct: 25,
    blurb: "Tilts toward stocks for a higher target, keeping enough bonds to soften the drops.",
  },
  {
    score: 7,
    label: "Growth",
    targetReturnPct: 21,
    confidencePct: [73, 80],
    typicalDrawdownPct: 30,
    blurb: "Mostly equities with a growth tilt. Expect real volatility in exchange for the higher target.",
  },
  {
    score: 8,
    label: "Aggressive growth",
    targetReturnPct: 25,
    confidencePct: [60, 70],
    typicalDrawdownPct: 38,
    blurb: "Aims for about 25% a year, but only hits it 6-7 times out of 10. Concentrated and volatile.",
  },
  {
    score: 9,
    label: "Very aggressive",
    targetReturnPct: 30,
    confidencePct: [50, 60],
    typicalDrawdownPct: 45,
    blurb: "High-conviction growth names dominate. As likely to miss the target as hit it.",
  },
  {
    score: 10,
    label: "Maximum growth",
    targetReturnPct: 36,
    confidencePct: [40, 50],
    typicalDrawdownPct: 55,
    blurb: "Everything on the highest-growth assets. Life-changing upside, genuinely painful downside.",
  },
];

export function riskFactor(score: number): RiskFactorProfile {
  return RISK_FACTORS[clampRisk(score) - 1];
}

/** One-line summary used next to the slider. */
export function riskFactorSummary(score: number): string {
  const f = riskFactor(score);
  const [lo, hi] = f.confidencePct;
  const conf = lo === hi ? `${lo}%` : `${lo}-${hi}%`;
  return `Aims for ~${f.targetReturnPct}% a year with ${conf} confidence`;
}
