// Recommendation selection logic (pure). Prices are fetched live elsewhere; this
// module only decides the risk-appropriate allocation and which real securities fill it.

export type AssetClass =
  | "US stocks"
  | "International"
  | "Bonds"
  | "Dividend"
  | "Growth"
  | "Individual"
  | "Real estate";

// Broad candidate universe of real US tickers, by category. Prices come from Polygon.
const UNIVERSE: Record<string, string[]> = {
  broadUS: ["VTI", "VOO", "ITOT"],
  intl: ["VXUS", "VEA", "IXUS"],
  bonds: ["BND", "AGG", "BNDX"],
  dividend: ["SCHD", "VYM"],
  growth: ["QQQ", "VUG"],
  individual: ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN"],
  reit: ["VNQ", "SCHH"],
};

// Names + reference prices for the candidate universe. Live prices override these when
// available; the references keep recommendations complete if a live call is rate-limited.
export const CANDIDATE_INFO: Record<string, { name: string; refPrice: number }> = {
  VTI: { name: "Vanguard Total Stock Market ETF", refPrice: 290 },
  VOO: { name: "Vanguard S&P 500 ETF", refPrice: 530 },
  ITOT: { name: "iShares Core S&P Total US Stock Market ETF", refPrice: 120 },
  VXUS: { name: "Vanguard Total International Stock ETF", refPrice: 65 },
  VEA: { name: "Vanguard FTSE Developed Markets ETF", refPrice: 52 },
  IXUS: { name: "iShares Core MSCI Total International Stock ETF", refPrice: 72 },
  BND: { name: "Vanguard Total Bond Market ETF", refPrice: 73 },
  AGG: { name: "iShares Core US Aggregate Bond ETF", refPrice: 99 },
  BNDX: { name: "Vanguard Total International Bond ETF", refPrice: 49 },
  SCHD: { name: "Schwab US Dividend Equity ETF", refPrice: 27 },
  VYM: { name: "Vanguard High Dividend Yield ETF", refPrice: 125 },
  QQQ: { name: "Invesco QQQ Trust (Nasdaq-100)", refPrice: 480 },
  VUG: { name: "Vanguard Growth ETF", refPrice: 400 },
  AAPL: { name: "Apple Inc.", refPrice: 230 },
  MSFT: { name: "Microsoft Corporation", refPrice: 420 },
  NVDA: { name: "NVIDIA Corporation", refPrice: 130 },
  GOOGL: { name: "Alphabet Inc.", refPrice: 180 },
  AMZN: { name: "Amazon.com Inc.", refPrice: 185 },
  VNQ: { name: "Vanguard Real Estate ETF", refPrice: 90 },
  SCHH: { name: "Schwab US REIT ETF", refPrice: 21 },
};

const CLASS_LABEL: Record<string, AssetClass> = {
  broadUS: "US stocks",
  intl: "International",
  bonds: "Bonds",
  dividend: "Dividend",
  growth: "Growth",
  individual: "Individual",
  reit: "Real estate",
};

const WHY: Record<string, string> = {
  broadUS: "Low-cost exposure to the entire US market — the diversified core of most sound portfolios.",
  intl: "Diversification beyond the US so your returns don't ride on one country alone.",
  bonds: "Ballast that cushions the ride when stocks fall, sized to your risk level.",
  dividend: "Steadier, income-paying companies that tend to swing less than the market.",
  growth: "A tilt toward faster-growing companies for more upside (and more volatility).",
  individual: "A small conviction sleeve in a leading company, capped to limit single-stock risk.",
  reit: "Real estate for extra diversification and income, uncorrelated with much of the market.",
};

interface Slice {
  cls: keyof typeof UNIVERSE;
  pct: number;
}

function allocationFor(risk: number): Slice[] {
  if (risk <= 2)
    return [
      { cls: "bonds", pct: 65 },
      { cls: "broadUS", pct: 25 },
      { cls: "intl", pct: 10 },
    ];
  if (risk <= 4)
    return [
      { cls: "bonds", pct: 45 },
      { cls: "broadUS", pct: 30 },
      { cls: "intl", pct: 15 },
      { cls: "dividend", pct: 10 },
    ];
  if (risk <= 6)
    return [
      { cls: "bonds", pct: 20 },
      { cls: "broadUS", pct: 40 },
      { cls: "intl", pct: 20 },
      { cls: "growth", pct: 12 },
      { cls: "reit", pct: 8 },
    ];
  if (risk <= 8)
    return [
      { cls: "bonds", pct: 10 },
      { cls: "broadUS", pct: 35 },
      { cls: "intl", pct: 20 },
      { cls: "growth", pct: 15 },
      { cls: "individual", pct: 15 },
      { cls: "reit", pct: 5 },
    ];
  return [
    { cls: "broadUS", pct: 35 },
    { cls: "intl", pct: 15 },
    { cls: "growth", pct: 20 },
    { cls: "individual", pct: 25 },
    { cls: "reit", pct: 5 },
  ];
}

// Higher risk reaches deeper into each list (e.g. NVDA over AAPL for the individual sleeve).
function pickTicker(cls: keyof typeof UNIVERSE, risk: number): string {
  const list = UNIVERSE[cls];
  const idx = Math.min(list.length - 1, Math.floor((risk / 10) * list.length));
  return list[idx];
}

export interface RecTarget {
  ticker: string;
  allocationPct: number;
  assetClass: AssetClass;
  why: string;
}

/**
 * Amount also shapes the mix, not just the dollar sizing: a small starting amount is kept
 * simple and stable (you can't meaningfully diversify $500 into a risky sleeve), while more
 * money unlocks the fuller stable-plus-growth blend the risk score allows.
 */
function effectiveRisk(riskScore: number, amount: number): number {
  const risk = Math.max(1, Math.min(10, riskScore));
  let cap = 10;
  if (amount > 0 && amount < 2000) cap = 3;
  else if (amount < 10000) cap = 6;
  else if (amount < 50000) cap = 8;
  return Math.min(risk, cap);
}

export function buildRecommendation(riskScore: number, amount = 0): RecTarget[] {
  const risk = effectiveRisk(riskScore, amount);
  return allocationFor(risk).map((s) => ({
    ticker: pickTicker(s.cls, risk),
    allocationPct: s.pct,
    assetClass: CLASS_LABEL[s.cls],
    why: WHY[s.cls],
  }));
}
