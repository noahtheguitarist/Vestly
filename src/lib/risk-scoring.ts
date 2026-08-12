import type { FinancialIntake } from "./types";
import { emergencyFundTarget } from "./mock-data";

/**
 * The risk score is derived from the user's finances, not from asking them.
 *
 * It used to be anchored on a "how do you feel about volatility" dropdown, with the
 * money only nudging it a point either way. That measured willingness, and then
 * presented it as though it were capacity: someone on $1,000 a month who picked
 * "High" was handed an 8/10 and an aggressive portfolio, and the number never moved
 * no matter what their actual position was. Comfort with volatility is not the same
 * thing as the ability to absorb it, and only one of those is knowable from data.
 *
 * Two stages, because they answer different questions.
 */

interface Factor {
  id: string;
  label: string;
  /** Share of the capacity score, summing to 1. */
  weight: number;
  /** This user's standing on the factor, 0-1. */
  value: number;
  /** The underlying figure, for showing the work. */
  detail: string;
}

export interface RiskCapacity {
  /** What the rest of the app uses. */
  score: number;
  factors: Factor[];
  /** What the factors alone would give, before income scales them. */
  uncapped: number;
  /** 0.2-1. How much of that score the user's income can actually support. */
  incomeFactor: number;
  /** True when income pulled the score below what the factors alone would give. */
  capped: boolean;
  /** The income the scaling was read off, for explaining it. */
  income: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * How much of the factor score a given monthly income can actually support, 0.2-1.
 *
 * Ratios describe how well someone is playing the hand they have; they say nothing
 * about how big the hand is. A person earning $1,000 a month can run a 50% savings
 * rate and a year of expenses in cash — genuinely excellent habits — and still have
 * little capacity to absorb a 25% drawdown, because there is no surplus behind it to
 * rebuild from and no way to earn the loss back quickly. Income is what turns a bad
 * year from a setback into a crisis, so it belongs above the other factors rather
 * than averaged in among them, where strong ratios would drown it out.
 *
 * It scales the score rather than capping it. A hard ceiling was the first attempt
 * and it made the other five factors decorative: at $1,000 a month, a 30-year
 * horizon with a full cushion and a 2-year horizon with no savings both pinned to
 * exactly the ceiling, and the breakdown showed five bars that had changed nothing.
 * Scaling compresses the range instead — a small income means a cautious plan, but
 * horizon and cushion still move it within what that income can carry.
 */
function incomeFactorFor(monthlyIncome: number): number {
  return clamp01(0.2 + 0.8 * clamp01((monthlyIncome - 500) / 7_500));
}

export function computeRiskCapacity(intake: FinancialIntake): RiskCapacity {
  const income = Math.max(0, intake.monthlyIncome);
  const expenses = Math.max(0, intake.fixedMonthlyExpenses);
  const target = emergencyFundTarget(intake);
  const surplus = income - expenses;
  const highestApr = intake.debts.reduce((m, d) => Math.max(m, d.apr), 0);

  // Each factor is scored 0-1 against the point where more of it stops buying more
  // capacity: 20 years of runway, twice the emergency-fund target, a 40% surplus.
  const horizon = clamp01((intake.timeHorizonYears - 1) / 19);
  const cushion =
    target > 0 ? clamp01(intake.currentSavings / target / 2) : intake.currentSavings > 0 ? 1 : 0;
  const margin = income > 0 ? clamp01(surplus / income / 0.4) : 0;
  const stability =
    intake.incomeStability === "stable" ? 1 : intake.incomeStability === "somewhat stable" ? 0.5 : 0;
  const debt = clamp01(1 - highestApr / 10);

  const factors: Factor[] = [
    {
      id: "horizon",
      label: "Time horizon",
      weight: 0.35,
      value: horizon,
      detail: `${intake.timeHorizonYears} ${intake.timeHorizonYears === 1 ? "year" : "years"}`,
    },
    {
      id: "cushion",
      label: "Emergency cushion",
      weight: 0.2,
      value: cushion,
      detail: target > 0 ? `${Math.round((intake.currentSavings / target) * 100)}% of target` : "no target set",
    },
    {
      id: "margin",
      label: "Monthly surplus",
      weight: 0.2,
      value: margin,
      detail: income > 0 ? `${Math.round((surplus / income) * 100)}% of income` : "no income entered",
    },
    {
      id: "stability",
      label: "Income stability",
      weight: 0.15,
      value: stability,
      detail: intake.incomeStability,
    },
    {
      id: "debt",
      label: "Debt cost",
      weight: 0.1,
      value: debt,
      detail: highestApr > 0 ? `${highestApr}% APR` : "no debt",
    },
  ];

  const weighted = factors.reduce((sum, f) => sum + f.weight * f.value, 0);
  const uncapped = clampRisk(1 + 9 * weighted);
  const incomeFactor = incomeFactorFor(income);

  return {
    // Scaled about 1 rather than 0, so the floor of the scale stays "safest" and a
    // small income compresses the distance above it.
    score: clampRisk(1 + (uncapped - 1) * incomeFactor),
    factors,
    uncapped,
    incomeFactor,
    capped: incomeFactor < 1 && clampRisk(1 + (uncapped - 1) * incomeFactor) < uncapped,
    income,
  };
}

export function computeRiskScore(intake: FinancialIntake): number {
  return computeRiskCapacity(intake).score;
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
