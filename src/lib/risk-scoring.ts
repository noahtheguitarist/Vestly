import type { FinancialIntake } from "./types";
import { emergencyFundTarget } from "./mock-data";
import { formatCurrency } from "./format";

/**
 * The risk score is derived from the user's finances, not from asking them.
 *
 * It used to be anchored on a "how do you feel about volatility" dropdown, with the
 * money only nudging it a point either way. That measured willingness, and then
 * presented it as though it were capacity: someone on $1,000 a month who picked
 * "High" was handed an 8/10 and an aggressive portfolio, and the number never moved
 * no matter what their actual position was. Comfort with volatility is not the same
 * thing as the ability to absorb it, and only one of those is knowable from data.
 */

/**
 * `capacity` factors are things the user has, and they build the score.
 * `drag` factors are things working against them, and they take it away.
 *
 * The distinction is the whole point. See `computeRiskCapacity`.
 */
export type FactorKind = "capacity" | "drag";

export interface Factor {
  id: string;
  label: string;
  /**
   * For a capacity factor, its share of the score — these sum to 1.
   * For a drag, the most it can subtract.
   */
  weight: number;
  /** This user's standing on the factor, 0-1. On a drag, 1 means "not a problem". */
  value: number;
  /** The underlying figure, for showing the work. */
  detail: string;
  kind: FactorKind;
}

export interface RiskCapacity {
  /** What the rest of the app uses. */
  score: number;
  factors: Factor[];
  /** The single factor doing most to hold the score down, for explaining it. */
  weakest: Factor;
  /** The single capacity factor doing most to lift it. */
  strongest: Factor;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Six things you have, minus two things working against you.
 *
 * Income went through a hard ceiling and then a multiplier before landing here, and
 * both were wrong in the same way: they let one answer decide the outcome. Under the
 * ceiling, $1,000 a month pinned the score to 3 whether the horizon was 2 years or
 * 30, and the other bars in the breakdown were decoration. Under the multiplier it
 * still set the whole reachable range, so a low earner with no debt, secure work and
 * a real invested base could never climb out of "cautious" no matter how much the
 * rest of their position argued for it.
 *
 * Replacing that with a flat weighted sum fixed the ceiling and introduced a subtler
 * error: it paid people for the absence of problems. Being debt-free scored 12% and
 * having a steady job scored 13%, so someone on $1,000 a month with $3,200 to their
 * name collected a quarter of the model — more than half of everything they scored —
 * for owing nobody and turning up to work. Both of those are the baseline this plan
 * already assumes. Neither is money you can put at risk. The score drifted to the
 * middle for anyone whose life was merely tidy, which is how a profile that plainly
 * could not sit through a 20% drawdown came out at 5 and got handed a balanced mix.
 *
 * So the two kinds of input are kept apart. Six capacity factors — horizon, assets,
 * income, cushion, surplus, experience — split 100% of the score between them, and
 * every one of them is something the user actually has. Debt cost and job security
 * are drags: at their best they subtract nothing, and at their worst they take away
 * up to 22% and 18%. Nobody is paid for not having a problem, and no single factor
 * can decide the answer in either direction.
 *
 * What that buys is the thing income used to be faking. Capacity now has to be
 * *funded*, so a small balance reads as a small balance — while a low earner who is
 * debt-free with secure work still lands well above the same earner carrying a card
 * at 22%, because the drags are exactly what separates them.
 */
export function computeRiskCapacity(intake: FinancialIntake): RiskCapacity {
  const income = Math.max(0, intake.monthlyIncome);
  const expenses = Math.max(0, intake.fixedMonthlyExpenses);
  const target = emergencyFundTarget(intake);
  const surplus = income - expenses;
  const highestApr = intake.debts.reduce((m, d) => Math.max(m, d.apr), 0);
  const invested = Math.max(0, intake.existingInvestmentsValue);
  const holdings = intake.existingHoldings?.length ?? 0;

  const horizon = clamp01((intake.timeHorizonYears - 1) / 19);
  const incomeLevel = clamp01((income - 500) / 7_500);
  // Savings and investments together, against two years of living costs. This is the
  // "how big is the hand" measure that income alone was standing in for, and it is
  // where an existing portfolio earns its keep: money already invested is capacity
  // in a way that a monthly figure isn't.
  const assets = expenses > 0 ? clamp01((intake.currentSavings + invested) / (expenses * 24)) : 0;
  const cushion =
    target > 0 ? clamp01(intake.currentSavings / target / 2) : intake.currentSavings > 0 ? 1 : 0;
  const margin = income > 0 ? clamp01(surplus / income / 0.4) : 0;
  const stability =
    intake.incomeStability === "stable" ? 1 : intake.incomeStability === "somewhat stable" ? 0.5 : 0;
  // Not all debt is a reason to hold back. A 5% loan used to cost half this factor,
  // which said something the rest of the app doesn't believe: that money is cheaper
  // than the return the plan is built to earn, so carrying it isn't what stops you
  // investing. A card at 22% is. Nothing below 6%, ramping to the full penalty at
  // 20% — so the 8% that `riskGuards` warns on is where this starts to bite too.
  const debt = clamp01((20 - highestApr) / 14);
  // Someone who already holds a few positions has sat through market moves without
  // selling, which is the behaviour the whole plan depends on.
  const experience = clamp01(holdings / 3);

  const factors: Factor[] = [
    {
      id: "horizon",
      label: "Time horizon",
      weight: 0.26,
      value: horizon,
      detail: `${intake.timeHorizonYears} ${intake.timeHorizonYears === 1 ? "year" : "years"}`,
      kind: "capacity",
    },
    {
      id: "assets",
      label: "Savings & investments",
      weight: 0.21,
      value: assets,
      detail:
        expenses > 0
          ? `${Math.round((intake.currentSavings + invested) / expenses)} months of costs`
          : formatCurrency(intake.currentSavings + invested),
      kind: "capacity",
    },
    {
      id: "income",
      label: "Monthly income",
      weight: 0.18,
      value: incomeLevel,
      detail: formatCurrency(income),
      kind: "capacity",
    },
    {
      id: "cushion",
      label: "Emergency cushion",
      weight: 0.14,
      value: cushion,
      detail:
        target > 0 ? `${Math.round((intake.currentSavings / target) * 100)}% of target` : "no target set",
      kind: "capacity",
    },
    {
      id: "margin",
      label: "Monthly surplus",
      weight: 0.13,
      value: margin,
      detail: income > 0 ? `${Math.round((surplus / income) * 100)}% of income` : "no income entered",
      kind: "capacity",
    },
    {
      id: "experience",
      label: "Investing experience",
      weight: 0.08,
      value: experience,
      detail: holdings === 0 ? "nothing held yet" : `${holdings} holding${holdings === 1 ? "" : "s"}`,
      kind: "capacity",
    },
    {
      id: "debt",
      label: "Debt cost",
      weight: 0.22,
      value: debt,
      detail: highestApr > 0 ? `${highestApr}% APR` : "no debt",
      kind: "drag",
    },
    {
      id: "stability",
      label: "Job security",
      weight: 0.18,
      value: stability,
      detail: intake.incomeStability,
      kind: "drag",
    },
  ];

  // Capacity is what you have; the drags are taken off the top of it. A drag sitting
  // at 1 costs nothing, which is the point — nobody is credited for being debt-free,
  // they are simply not charged for the alternative.
  const built = factors.reduce((sum, f) => (f.kind === "capacity" ? sum + f.weight * f.value : sum), 0);
  const lost = factors.reduce((sum, f) => (f.kind === "drag" ? sum + f.weight * (1 - f.value) : sum), 0);

  // Ranked by how much each factor is costing — a capacity factor by the weight it
  // leaves on the table, a drag by what it actively subtracts. The two are the same
  // arithmetic, so the copy can name the single thing most responsible for the number.
  const byShortfall = [...factors].sort((a, b) => b.weight * (1 - b.value) - a.weight * (1 - a.value));
  // Only capacity factors lift the score, so only they can be the strongest.
  const byContribution = factors
    .filter((f) => f.kind === "capacity")
    .sort((a, b) => b.weight * b.value - a.weight * a.value);

  return {
    score: clampRisk(1 + 9 * clamp01(built - lost)),
    factors,
    weakest: byShortfall[0],
    strongest: byContribution[0],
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
