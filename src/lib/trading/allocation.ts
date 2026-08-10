// How Vestly splits investable money between automated day trading and long-term
// investing. Day trading is the higher-risk sleeve, so its share scales with both
// risk tolerance and how much money is actually on the table — someone investing
// $150 a month can't afford a 45% day-trading sleeve the way someone investing
// $4,000 can, even at identical risk tolerance.
//
// The result is bounded to a 75/25 floor and a 55/45 ceiling.

export interface AllocationSplit {
  /** Dollars for the automated day-trading sleeve. */
  dayTrading: number;
  /** Dollars for the long-term portfolio. */
  longTerm: number;
  dayTradingPct: number;
  longTermPct: number;
  /** Plain-language reason for this particular split. */
  rationale: string;
}

const MIN_DT_PCT = 25;
const MAX_DT_PCT = 45;

export function splitAllocation(investable: number, riskScore: number): AllocationSplit {
  const risk = Math.max(1, Math.min(10, riskScore));
  const amount = Math.max(0, investable);

  // Risk contributes up to 14 points: risk 1 adds nothing, risk 10 adds the lot.
  const riskComponent = ((risk - 1) / 9) * 14;

  // Wealth contributes up to 8 points on a log scale — the jump from $200 to
  // $2,000 a month matters far more than $20,000 to $200,000.
  const wealthComponent =
    amount > 0 ? Math.min(8, Math.max(0, (Math.log10(amount) - 2.3) * 7)) : 0;

  const rawPct = MIN_DT_PCT + riskComponent + wealthComponent;
  const dayTradingPct = Math.round(Math.max(MIN_DT_PCT, Math.min(MAX_DT_PCT, rawPct)));
  const dayTrading = Math.round((amount * dayTradingPct) / 100);

  return {
    dayTrading,
    longTerm: Math.max(0, amount - dayTrading),
    dayTradingPct,
    longTermPct: 100 - dayTradingPct,
    rationale: rationaleFor(dayTradingPct, risk, amount),
  };
}

function rationaleFor(dtPct: number, risk: number, amount: number): string {
  const riskWord = risk <= 3 ? "low" : risk <= 6 ? "moderate" : "high";
  if (dtPct <= 28) {
    return `Your ${riskWord} risk profile and the amount you have available argue for keeping most of your money in the steady, diversified sleeve — day trading gets the smaller share until either grows.`;
  }
  if (dtPct >= 42) {
    return `A ${riskWord} risk profile plus a larger monthly amount means you can absorb more volatility, so the active sleeve gets close to its maximum share. It never exceeds 45%.`;
  }
  if (amount < 1000) {
    return `With a smaller monthly amount we keep the active sleeve modest — a bad week hurts proportionally more when there's less cushion behind it.`;
  }
  return `Balanced between the two: enough in long-term holdings to compound quietly, enough in the active sleeve to matter, sized to your ${riskWord} risk profile.`;
}
