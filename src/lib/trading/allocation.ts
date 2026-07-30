// How Vestly splits investable money between automated day trading and long-term investing.
// Day trading is higher-risk, so the share scales with risk tolerance and is capped.

export interface AllocationSplit {
  dayTrading: number;
  longTerm: number;
  dayTradingPct: number;
}

export function splitAllocation(investable: number, riskScore: number): AllocationSplit {
  const risk = Math.max(1, Math.min(10, riskScore));
  let pct = 20;
  if (risk >= 7) pct = 40;
  else if (risk >= 4) pct = 30;
  const dayTrading = Math.round((investable * pct) / 100);
  return { dayTrading, longTerm: Math.max(0, investable - dayTrading), dayTradingPct: pct };
}
