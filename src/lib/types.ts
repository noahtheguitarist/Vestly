export type Timeframe = "1D" | "1W" | "1M" | "1Y" | "5Y" | "10Y" | "ALL";

export type SecurityType = "stock" | "fund" | "bond";

/** Human-readable name for a 1-10 risk score. The canonical list lives in
 *  RISK_FACTORS (risk-scoring.ts); this stays a string so the two can evolve
 *  without a type break every time wording changes. */
export type RiskLabel = string;

export interface PricePoint {
  date: string; // ISO date
  value: number;
  benchmarkValue: number;
}

export interface Security {
  ticker: string;
  name: string;
  type: SecurityType;
  price: number;
  changeDay: number; // $ change today
  changeDayPct: number; // % change today
  description: string; // plain language: what is it
  thesis: string; // why it might be recommended
  catalystsUp: string[];
  catalystsDown: string[];
  historicalAnnualReturnPct: number; // trailing average, for context
  benchmark: string; // e.g. "S&P 500"
  // equity/fund stats
  marketCap?: number;
  peRatio?: number;
  dividendYieldPct?: number;
  week52Low?: number;
  week52High?: number;
  volume?: number;
  expenseRatioPct?: number;
  // bond stats
  yieldPct?: number;
  maturityDate?: string;
  creditRating?: string;
  couponPct?: number;
  history: PricePoint[];
}

export interface Holding {
  ticker: string;
  shares: number;
  costBasis: number; // $ per share average cost
  allocationTargetPct: number; // target % of portfolio per risk model
  addedAt: string;
  whyRecommended: string;
}

export interface DebtItem {
  id: string;
  type: string;
  balance: number;
  apr: number;
}

/** Something the user already owns, entered during onboarding.
 *
 *  Recorded as a position rather than a monthly figure because that's what the
 *  recommender actually needs: knowing someone already holds $8,000 of an S&P 500
 *  fund is what stops us handing them a ninth thousand of the same thing. Either
 *  `shares` or `value` is enough — whichever the user happens to know — and the
 *  dollar value is what every downstream calculation uses. */
export interface ExistingHolding {
  ticker: string;
  name: string;
  type: SecurityType;
  /** Share count, when that's how the user entered it. */
  shares?: number;
  /** Price per share at the time of entry, for turning shares into dollars. */
  price?: number;
  /** Current market value in dollars. Always populated. */
  value: number;
}

export interface FinancialIntake {
  monthlyIncome: number;
  fixedMonthlyExpenses: number;
  currentSavings: number;
  emergencyFundTargetMonths: number; // 3-6
  debts: DebtItem[];
  timeHorizonYears: number;
  /** Sum of `existingHoldings`. Kept denormalized so callers that only need the
   *  total don't have to reduce the list. */
  existingInvestmentsValue: number;
  existingHoldings: ExistingHolding[];
  statedRiskTolerance: "low" | "medium" | "high";
  incomeStability: "unstable" | "somewhat stable" | "stable";
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  /**
   * Share of total portfolio value earmarked for this goal, 0-100. This is what
   * makes progress real: "retirement is 30% of what I own" is a claim on actual
   * money that moves with the portfolio, not a separate number to keep updated.
   *
   * `undefined` means never chosen, and only that. A literal 0 is a decision — the
   * emergency fund is deliberately 0, being cash the user holds rather than
   * something the portfolio funds — so the two cannot share a representation.
   */
  allocationPct?: number;
  targetDate: string; // ISO date
  timeHorizonLabel: string;
  linkedHoldingTickers: string[];
}

export interface ActivityEvent {
  id: string;
  date: string;
  type: "recommendation" | "deposit" | "market_move" | "risk_change" | "goal";
  title: string;
  why: string;
}

export interface NewsItem {
  id: string;
  ticker: string;
  headline: string;
  summary: string;
  date: string;
  source: string;
  url?: string; // present for live (Polygon) news; absent for sample data
}

export interface UserProfile {
  name: string;
  email: string;
  riskScore: number; // 1-10
  riskLabel: RiskLabel;
  onboardingComplete: boolean;
  notificationPrefs: {
    weeklyEmail: boolean;
    proactiveNudges: boolean;
    downturnCheckIns: boolean;
  };
}

export interface PortfolioState {
  cashUninvested: number;
  holdings: Holding[];
  history: Record<Timeframe, PricePoint[]>;
}
