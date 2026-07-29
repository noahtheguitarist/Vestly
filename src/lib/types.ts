export type Timeframe = "1D" | "1W" | "1M" | "1Y" | "ALL";

export type SecurityType = "stock" | "fund" | "bond";

export type RiskLabel =
  | "Very Conservative"
  | "Conservative"
  | "Moderately Conservative"
  | "Balanced"
  | "Moderately Growth"
  | "Growth"
  | "Aggressive Growth"
  | "Very Aggressive";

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

export interface FinancialIntake {
  monthlyIncome: number;
  fixedMonthlyExpenses: number;
  currentSavings: number;
  emergencyFundTargetMonths: number; // 3-6
  debts: DebtItem[];
  timeHorizonYears: number;
  existingInvestmentsValue: number;
  statedRiskTolerance: "low" | "medium" | "high";
  incomeStability: "unstable" | "somewhat stable" | "stable";
  monthlyAlreadyInvested: number;
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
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
