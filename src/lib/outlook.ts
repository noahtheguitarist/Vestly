import type { Security } from "./types";

export interface Outlook {
  expectedPct: number; // central projected 1-year return
  bandPct: number; // +/- range width
  lowPct: number;
  highPct: number;
  tier: "Lower" | "Moderate" | "Higher";
}

/**
 * A projected one-year return with a risk band, per the product spec:
 * lower-risk holdings get a tight band (~±2%), moderate ~±8%, higher ~±18%.
 * This is a plain, honest illustration from typical historical behavior — never a guarantee.
 */
export function securityOutlook(s: Security): Outlook {
  let expectedPct: number;
  let bandPct: number;
  let tier: Outlook["tier"];

  if (s.type === "bond") {
    expectedPct = s.yieldPct ?? (s.historicalAnnualReturnPct || 4);
    bandPct = 2;
    tier = "Lower";
  } else if (s.type === "fund") {
    expectedPct = s.historicalAnnualReturnPct || 8;
    bandPct = 8;
    tier = "Moderate";
  } else {
    expectedPct = s.historicalAnnualReturnPct || 10;
    bandPct = 18;
    tier = "Higher";
  }

  return {
    expectedPct,
    bandPct,
    lowPct: expectedPct - bandPct,
    highPct: expectedPct + bandPct,
    tier,
  };
}
