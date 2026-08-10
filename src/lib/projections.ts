// Forward-looking projections for a security or a portfolio.
//
// These are estimates built from observed volatility and long-run asset-class
// behavior, not forecasts. Everything is expressed as a central estimate plus an
// explicit range at a stated confidence level, because a single number implies a
// precision that does not exist — and a range the user can see is the honest way
// to show that.

export interface Projection {
  /** Annualized central estimate, in %. */
  centralPct: number;
  /** Low and high ends of the range, in %. */
  lowPct: number;
  highPct: number;
  /** How often the outcome should land inside that range. */
  confidencePct: number;
  /** Annualized volatility used to build the range. */
  volatilityPct: number;
}

/** Z-scores for the confidence levels we offer. */
const Z: Record<number, number> = { 70: 1.036, 80: 1.282, 90: 1.645, 95: 1.96 };

export const CONFIDENCE_LEVELS = [70, 80, 90, 95] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

/**
 * Builds a projection from an expected return and a volatility estimate.
 *
 * The range narrows as the horizon lengthens because annualized volatility scales
 * with the square root of time — a single year can miss badly, while a ten-year
 * average return is far more predictable. That's the whole argument for a long
 * time horizon, made visible.
 */
export function project(opts: {
  expectedPct: number;
  volatilityPct: number;
  horizonYears: number;
  confidence: ConfidenceLevel;
}): Projection {
  const years = Math.max(0.08, opts.horizonYears);
  const z = Z[opts.confidence] ?? 1.645;
  // Standard error of the ANNUALIZED return over the horizon.
  const se = opts.volatilityPct / Math.sqrt(years);
  const band = z * se;
  return {
    centralPct: opts.expectedPct,
    lowPct: opts.expectedPct - band,
    highPct: opts.expectedPct + band,
    confidencePct: opts.confidence,
    volatilityPct: opts.volatilityPct,
  };
}

/** Cumulative growth of `amount` over `years` at an annual rate. */
export function compound(amount: number, annualPct: number, years: number): number {
  return amount * Math.pow(1 + annualPct / 100, years);
}

export interface HorizonOutcome {
  label: string;
  years: number;
  central: number;
  low: number;
  high: number;
}

/** Projected value of a holding across the standard reporting horizons. */
export function horizonOutcomes(
  amount: number,
  projection: Projection,
  horizons: Array<{ label: string; years: number }> = [
    { label: "1 week", years: 1 / 52 },
    { label: "1 month", years: 1 / 12 },
    { label: "1 year", years: 1 },
    { label: "5 years", years: 5 },
  ],
): HorizonOutcome[] {
  return horizons.map((h) => {
    // Re-widen the band for each horizon rather than reusing the input band.
    const z = Z[projection.confidencePct] ?? 1.645;
    const se = projection.volatilityPct / Math.sqrt(Math.max(0.02, h.years));
    return {
      label: h.label,
      years: h.years,
      central: compound(amount, projection.centralPct, h.years),
      low: compound(amount, projection.centralPct - z * se, h.years),
      high: compound(amount, projection.centralPct + z * se, h.years),
    };
  });
}

// ---------------------------------------------------------------------------
// Asset-class assumptions
// ---------------------------------------------------------------------------

/**
 * Long-run expected return and volatility by asset type. Deliberately conservative
 * relative to the last decade's realized returns — projecting the recent past
 * forward is how people end up disappointed.
 */
export function assumptionsFor(type: "stock" | "fund" | "bond", observedVolPct?: number) {
  const base = {
    bond: { expectedPct: 4.5, volatilityPct: 5 },
    fund: { expectedPct: 8.5, volatilityPct: 15 },
    stock: { expectedPct: 9.5, volatilityPct: 26 },
  }[type];

  // Blend in what this security has actually been doing, when we can measure it.
  const volatilityPct =
    observedVolPct && observedVolPct > 0
      ? base.volatilityPct * 0.5 + observedVolPct * 0.5
      : base.volatilityPct;

  return { expectedPct: base.expectedPct, volatilityPct };
}

/** Annualized volatility from a price series. */
export function realizedVolatility(values: number[]): number | undefined {
  if (values.length < 12) return undefined;
  const returns: number[] = [];
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] > 0) returns.push((values[i] - values[i - 1]) / values[i - 1]);
  }
  if (returns.length < 10) return undefined;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / returns.length;
  // Series are daily; 252 trading days a year.
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

// ---------------------------------------------------------------------------
// Explanations for the "?" tooltips
// ---------------------------------------------------------------------------

export const GLOSSARY = {
  centralProjection:
    "The middle of the range — our single best estimate of the average yearly return. It is not a prediction of any particular year: real years scatter widely around it, which is what the range beside it shows.",
  likelyRange:
    "The band that actual returns should fall inside most of the time. It's built from how much this investment has historically bounced around. A wider band means a less predictable investment, not a worse one.",
  confidenceInterval:
    "How often the real outcome should land inside the range shown. At 90% confidence, roughly nine years in ten would fall inside — and about one in ten would fall outside it, in either direction.",
  volatility:
    "How much the price swings around, expressed as a yearly percentage. Higher volatility means bigger moves in both directions, so it widens the range without changing the central estimate.",
  timeHorizon:
    "How long the money stays invested. Longer horizons narrow the range: a single year can miss badly, but averaged over a decade returns cluster much more tightly around the centre.",
  drawdown:
    "The worst peak-to-trough fall you should be prepared to sit through. It isn't a loss unless you sell — but it is what the ride actually feels like along the way.",
} as const;
