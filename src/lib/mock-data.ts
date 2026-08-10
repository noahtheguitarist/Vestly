import { mulberry32, seedFromString } from "./seeded-random";
import type {
  ActivityEvent,
  DebtItem,
  FinancialIntake,
  Goal,
  Holding,
  NewsItem,
  PricePoint,
  Security,
  Timeframe,
  UserProfile,
} from "./types";

// A fixed reference "today" keeps mock history stable across a session
// without drifting on every render.
const TODAY = new Date();

function daysAgo(n: number): Date {
  const d = new Date(TODAY);
  d.setDate(d.getDate() - n);
  return d;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

interface SeriesParams {
  seedKey: string;
  days: number;
  startValue: number;
  annualDriftPct: number; // expected annual return
  annualVolPct: number; // annualized volatility
  benchmarkAnnualDriftPct: number;
  benchmarkAnnualVolPct: number;
}

/** Generates a deterministic daily random-walk series ending "today". */
function generateDailySeries(params: SeriesParams): PricePoint[] {
  const rand = mulberry32(seedFromString(params.seedKey));
  const dailyDrift = params.annualDriftPct / 100 / 252;
  const dailyVol = params.annualVolPct / 100 / Math.sqrt(252);
  const benchDailyDrift = params.benchmarkAnnualDriftPct / 100 / 252;
  const benchDailyVol = params.benchmarkAnnualVolPct / 100 / Math.sqrt(252);

  const points: PricePoint[] = [];
  let value = params.startValue;
  let benchValue = params.startValue;

  for (let i = params.days; i >= 0; i--) {
    if (i !== params.days) {
      // Box-Muller for approx-normal noise
      const u1 = Math.max(rand(), 1e-6);
      const u2 = rand();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const u1b = Math.max(rand(), 1e-6);
      const u2b = rand();
      const zb = Math.sqrt(-2 * Math.log(u1b)) * Math.cos(2 * Math.PI * u2b);

      value = value * (1 + dailyDrift + dailyVol * z);
      benchValue = benchValue * (1 + benchDailyDrift + benchDailyVol * zb);
    }
    points.push({
      date: isoDate(daysAgo(i)),
      value: Math.max(value, 0),
      benchmarkValue: Math.max(benchValue, 0),
    });
  }
  return points;
}

function sliceLast<T>(arr: T[], n: number): T[] {
  return arr.slice(Math.max(0, arr.length - n));
}

/**
 * Scales every point in a generated series by a constant factor so it ends
 * exactly at `targetFinalValue` — smoothly, preserving the random walk's
 * shape. (Overwriting only the last point instead would create a one-day
 * cliff that wrecks every "% change over range" calculation downstream.)
 */
function rebaseToFinalValue(series: PricePoint[], targetFinalValue: number): PricePoint[] {
  const lastSimValue = series[series.length - 1].value;
  const scale = lastSimValue > 0 ? targetFinalValue / lastSimValue : 1;
  return series.map((p) => ({ ...p, value: p.value * scale }));
}

function generateIntraday(seedKey: string, lastClose: number): PricePoint[] {
  const rand = mulberry32(seedFromString(seedKey + "-intraday"));
  const points: PricePoint[] = [];
  let value = lastClose * (1 - 0.004 + rand() * 0.008);
  let bench = value;
  const steps = 26; // ~15 min increments over 6.5h session
  for (let i = 0; i <= steps; i++) {
    const t = new Date(TODAY);
    t.setHours(9, 30 + i * 15, 0, 0);
    if (i > 0) {
      const noise = (rand() - 0.5) * 0.006;
      const benchNoise = (rand() - 0.5) * 0.004;
      value = value * (1 + noise);
      bench = bench * (1 + benchNoise);
    }
    points.push({
      date: t.toISOString(),
      value,
      benchmarkValue: bench,
    });
  }
  return rebaseToFinalValue(points, lastClose);
}

export function historyForTimeframe(
  full: PricePoint[],
  timeframe: Timeframe,
  seedKey: string,
): PricePoint[] {
  switch (timeframe) {
    case "1D":
      return generateIntraday(seedKey, full[full.length - 1].value);
    case "1W":
      return sliceLast(full, 6);
    case "1M":
      return sliceLast(full, 22);
    case "1Y":
      return sliceLast(full, 252);
    case "5Y":
      return sliceLast(full, 252 * 5);
    // The sample series is only two years long, so anything past that is the
    // whole thing. Live data comes from Yahoo, which really does go back decades.
    case "10Y":
    case "ALL":
      return full;
  }
}

// ---------------------------------------------------------------------------
// Securities
// ---------------------------------------------------------------------------

const RAW_SECURITIES: Omit<Security, "history">[] = [
  {
    ticker: "VTI",
    name: "Vanguard Total Stock Market ETF",
    type: "fund",
    price: 289.42,
    changeDay: 1.86,
    changeDayPct: 0.65,
    description:
      "A single fund that owns a slice of nearly every publicly traded U.S. company — large, mid, and small — so one share gives you the whole U.S. stock market in miniature.",
    thesis:
      "Broad U.S. market exposure at very low cost (0.03% expense ratio) is the core building block for most long-term, diversified portfolios — it avoids the risk of picking individual winners and losers.",
    catalystsUp: [
      "Continued U.S. corporate earnings growth",
      "Falling interest rates making stocks more attractive vs. bonds",
      "Broad economic expansion",
    ],
    catalystsDown: [
      "A recession or earnings slowdown",
      "Rising rates pressuring valuations",
      "Geopolitical shocks causing a broad sell-off",
    ],
    historicalAnnualReturnPct: 10.2,
    benchmark: "S&P 500",
    marketCap: undefined,
    expenseRatioPct: 0.03,
    dividendYieldPct: 1.3,
    week52Low: 246.11,
    week52High: 298.87,
    volume: 3_200_000,
  },
  {
    ticker: "VXUS",
    name: "Vanguard Total International Stock ETF",
    type: "fund",
    price: 68.91,
    changeDay: -0.22,
    changeDayPct: -0.32,
    description:
      "Owns thousands of companies outside the U.S. — across Europe, Asia, and emerging markets — in one fund, so your portfolio isn't entirely dependent on the U.S. economy.",
    thesis:
      "International diversification reduces reliance on any single country's economic cycle. Historically, U.S. and international stocks have taken turns leading — owning both smooths the ride.",
    catalystsUp: [
      "Non-U.S. economies growing faster than expected",
      "A weaker U.S. dollar boosting foreign-currency returns",
      "Valuations abroad are currently cheaper than the U.S.",
    ],
    catalystsDown: [
      "Global trade tensions or tariffs",
      "Political instability in key markets",
      "A stronger U.S. dollar reducing returns when converted back",
    ],
    historicalAnnualReturnPct: 5.8,
    benchmark: "FTSE Global All Cap ex US",
    expenseRatioPct: 0.05,
    dividendYieldPct: 3.1,
    week52Low: 58.4,
    week52High: 70.75,
    volume: 4_100_000,
  },
  {
    ticker: "BND",
    name: "Vanguard Total Bond Market ETF",
    type: "bond",
    price: 73.18,
    changeDay: 0.05,
    changeDayPct: 0.07,
    description:
      "A fund of thousands of U.S. investment-grade bonds — government and corporate debt that pays regular interest. Bonds are loans; you're being paid interest for lending money.",
    thesis:
      "Bonds historically move differently than stocks and cushion a portfolio during stock downturns, while paying steady income. This is the ballast in a balanced portfolio.",
    catalystsUp: [
      "The Federal Reserve cutting interest rates (bond prices rise when rates fall)",
      "A stock market downturn driving investors toward safety",
    ],
    catalystsDown: [
      "The Federal Reserve raising interest rates (bond prices fall when rates rise)",
      "Persistent inflation eroding fixed interest payments",
    ],
    historicalAnnualReturnPct: 3.1,
    benchmark: "Bloomberg U.S. Aggregate Bond Index",
    expenseRatioPct: 0.03,
    yieldPct: 4.4,
    maturityDate: "Blended (avg ~8.2 yrs)",
    creditRating: "AA (avg)",
    couponPct: 3.8,
    week52Low: 68.9,
    week52High: 74.62,
    volume: 5_600_000,
  },
  {
    ticker: "AAPL",
    name: "Apple Inc.",
    type: "stock",
    price: 233.14,
    changeDay: -1.42,
    changeDayPct: -0.61,
    description:
      "Designs and sells the iPhone, Mac, iPad, and services like the App Store and iCloud — one of the largest and most profitable companies in the world.",
    thesis:
      "Apple's combination of hardware, a loyal customer base, and a fast-growing, high-margin services business (App Store, subscriptions) generates very consistent cash flow.",
    catalystsUp: [
      "Stronger-than-expected iPhone upgrade cycle",
      "Services revenue (App Store, subscriptions) continuing double-digit growth",
      "New product categories gaining traction",
    ],
    catalystsDown: [
      "Slowing iPhone sales in a saturated market",
      "Regulatory pressure on App Store fees",
      "China market share loss to local competitors",
    ],
    historicalAnnualReturnPct: 18.4,
    benchmark: "S&P 500",
    marketCap: 3_580_000_000_000,
    peRatio: 31.2,
    dividendYieldPct: 0.5,
    week52Low: 168.99,
    week52High: 245.35,
    volume: 48_000_000,
  },
  {
    ticker: "MSFT",
    name: "Microsoft Corporation",
    type: "stock",
    price: 421.77,
    changeDay: 3.05,
    changeDayPct: 0.73,
    description:
      "Makes Windows, Office, and Azure cloud computing — a diversified tech giant with a large, recurring-revenue software and cloud business.",
    thesis:
      "Microsoft's cloud (Azure) and subscription software (Microsoft 365) businesses provide durable, recurring revenue with strong margins, plus exposure to enterprise AI adoption.",
    catalystsUp: [
      "Azure cloud growth accelerating",
      "AI features (Copilot) driving new subscription revenue",
      "Continued enterprise software demand",
    ],
    catalystsDown: [
      "Slower cloud spending growth industry-wide",
      "Heavy AI infrastructure spending pressuring near-term margins",
      "Antitrust scrutiny",
    ],
    historicalAnnualReturnPct: 20.1,
    benchmark: "S&P 500",
    marketCap: 3_130_000_000_000,
    peRatio: 34.8,
    dividendYieldPct: 0.7,
    week52Low: 385.58,
    week52High: 468.35,
    volume: 21_000_000,
  },
  {
    ticker: "NVDA",
    name: "NVIDIA Corporation",
    type: "stock",
    price: 138.07,
    changeDay: 4.61,
    changeDayPct: 3.45,
    description:
      "Designs the graphics and AI processing chips (GPUs) that power video games, data centers, and most modern AI systems.",
    thesis:
      "NVIDIA's chips are the dominant hardware for training and running AI models. Its position is strong, but the stock's price already reflects very high growth expectations.",
    catalystsUp: [
      "Continued heavy data-center AI infrastructure spending",
      "New chip generations extending its technical lead",
      "Expansion into new markets (robotics, autonomous vehicles)",
    ],
    catalystsDown: [
      "Any slowdown in AI infrastructure spending",
      "Increased competition from custom chips or rivals",
      "Export restrictions limiting sales to some countries",
      "High valuation makes the stock sensitive to any disappointment",
    ],
    historicalAnnualReturnPct: 61.3,
    benchmark: "S&P 500",
    marketCap: 3_390_000_000_000,
    peRatio: 46.5,
    dividendYieldPct: 0.03,
    week52Low: 75.61,
    week52High: 153.13,
    volume: 210_000_000,
  },
  {
    ticker: "JNJ",
    name: "Johnson & Johnson",
    type: "stock",
    price: 156.83,
    changeDay: 0.41,
    changeDayPct: 0.26,
    description:
      "A global healthcare company making pharmaceuticals and medical devices — one of the most stable, defensive large companies in the market.",
    thesis:
      "Healthcare demand is relatively steady regardless of the economic cycle, and J&J has paid a growing dividend for over 60 consecutive years, making it a lower-volatility holding.",
    catalystsUp: [
      "New drug approvals in its pharmaceutical pipeline",
      "Medical device demand recovering post-pandemic",
    ],
    catalystsDown: [
      "Ongoing litigation related to talc products",
      "Patent expirations on key drugs reducing revenue",
    ],
    historicalAnnualReturnPct: 7.9,
    benchmark: "S&P 500",
    marketCap: 378_000_000_000,
    peRatio: 15.9,
    dividendYieldPct: 3.2,
    week52Low: 140.68,
    week52High: 168.91,
    volume: 6_800_000,
  },
  {
    ticker: "VNQ",
    name: "Vanguard Real Estate ETF",
    type: "fund",
    price: 91.34,
    changeDay: -0.58,
    changeDayPct: -0.63,
    description:
      "Owns a broad basket of real estate investment trusts (REITs) — companies that own income-producing property like apartments, warehouses, and offices.",
    thesis:
      "Real estate can diversify a stock/bond portfolio and provides income through required REIT dividend payouts, though it's sensitive to interest rates.",
    catalystsUp: [
      "Falling interest rates lowering REIT borrowing costs",
      "Strong rental demand and occupancy",
    ],
    catalystsDown: [
      "Rising rates increasing borrowing costs and reducing property values",
      "Office real estate weakness from remote work trends",
    ],
    historicalAnnualReturnPct: 6.1,
    benchmark: "MSCI US REIT Index",
    expenseRatioPct: 0.13,
    dividendYieldPct: 3.9,
    week52Low: 82.1,
    week52High: 96.44,
    volume: 3_900_000,
  },
  {
    ticker: "US10Y",
    name: "U.S. Treasury Note (10-Year)",
    type: "bond",
    price: 98.42,
    changeDay: 0.08,
    changeDayPct: 0.08,
    description:
      "A loan directly to the U.S. government that pays fixed interest twice a year and returns your principal after 10 years — considered one of the safest investments in the world.",
    thesis:
      "Backed by the full faith and credit of the U.S. government, Treasury notes are the benchmark 'risk-free' asset — useful for capital preservation and predictable income.",
    catalystsUp: [
      "The Federal Reserve cutting interest rates",
      "A flight to safety during market stress",
    ],
    catalystsDown: [
      "The Federal Reserve raising interest rates",
      "Rising inflation expectations",
    ],
    historicalAnnualReturnPct: 2.8,
    benchmark: "ICE U.S. Treasury 7-10 Year Index",
    yieldPct: 4.28,
    maturityDate: "2036-05-15",
    creditRating: "AA+ (S&P)",
    couponPct: 4.125,
    week52Low: 95.8,
    week52High: 101.15,
    volume: undefined,
  },
  {
    ticker: "MUB",
    name: "iShares National Muni Bond ETF",
    type: "bond",
    price: 106.55,
    changeDay: 0.11,
    changeDayPct: 0.1,
    description:
      "A fund of municipal bonds issued by U.S. states and cities. Interest is generally exempt from federal (and sometimes state) income tax.",
    thesis:
      "For investors in higher tax brackets, municipal bonds' tax-exempt interest can produce a better after-tax return than comparable taxable bonds.",
    catalystsUp: [
      "Falling interest rates",
      "Rising demand from investors seeking tax-advantaged income",
    ],
    catalystsDown: [
      "Rising interest rates",
      "State/local budget stress in specific issuers",
    ],
    historicalAnnualReturnPct: 2.4,
    benchmark: "S&P National AMT-Free Municipal Bond Index",
    expenseRatioPct: 0.05,
    yieldPct: 3.4,
    maturityDate: "Blended (avg ~13 yrs)",
    creditRating: "AA (avg)",
    couponPct: 4.0,
    week52Low: 103.2,
    week52High: 108.44,
    volume: 1_100_000,
  },
];

export const SECURITIES: Security[] = RAW_SECURITIES.map((s) => {
  const days = 730;
  const startValue =
    s.price /
    Math.pow(1 + s.historicalAnnualReturnPct / 100, days / 365);
  const vol =
    s.type === "bond" ? 4 : s.type === "fund" ? 14 : 22 + (s.ticker === "NVDA" ? 20 : 0);
  const rawFull = generateDailySeries({
    seedKey: s.ticker,
    days,
    startValue,
    annualDriftPct: s.historicalAnnualReturnPct,
    annualVolPct: vol,
    benchmarkAnnualDriftPct: 10.2,
    benchmarkAnnualVolPct: 15,
  });
  const full = rebaseToFinalValue(rawFull, s.price);
  return { ...s, history: full };
});

export function getSecurity(ticker: string): Security | undefined {
  return SECURITIES.find((s) => s.ticker.toUpperCase() === ticker.toUpperCase());
}

// ---------------------------------------------------------------------------
// Portfolio / Holdings
// ---------------------------------------------------------------------------

export const HOLDINGS: Holding[] = [
  {
    ticker: "VTI",
    shares: 62.4,
    costBasis: 251.1,
    allocationTargetPct: 42,
    addedAt: isoDate(daysAgo(340)),
    whyRecommended:
      "Core U.S. equity exposure sized to your Balanced risk profile and 12-year time horizon.",
  },
  {
    ticker: "VXUS",
    shares: 118.2,
    costBasis: 61.4,
    allocationTargetPct: 18,
    addedAt: isoDate(daysAgo(340)),
    whyRecommended:
      "International diversification so returns aren't dependent on the U.S. market alone.",
  },
  {
    ticker: "BND",
    shares: 210.6,
    costBasis: 74.8,
    allocationTargetPct: 25,
    addedAt: isoDate(daysAgo(340)),
    whyRecommended:
      "Bond ballast to reduce portfolio volatility given your moderate risk tolerance.",
  },
  {
    ticker: "AAPL",
    shares: 12.0,
    costBasis: 198.5,
    allocationTargetPct: 6,
    addedAt: isoDate(daysAgo(210)),
    whyRecommended:
      "Small individual-stock allocation for long-term growth conviction, capped at 6% to limit single-stock risk.",
  },
  {
    ticker: "MSFT",
    shares: 6.5,
    costBasis: 402.2,
    allocationTargetPct: 5,
    addedAt: isoDate(daysAgo(210)),
    whyRecommended:
      "Diversified tech exposure with a durable, recurring-revenue business model.",
  },
  {
    ticker: "VNQ",
    shares: 22.0,
    costBasis: 89.0,
    allocationTargetPct: 4,
    addedAt: isoDate(daysAgo(120)),
    whyRecommended:
      "A small real-estate sleeve for additional diversification and income.",
  },
];

export const CASH_UNINVESTED = 1240.55;

function totalPortfolioValue(): number {
  return HOLDINGS.reduce((sum, h) => {
    const sec = getSecurity(h.ticker);
    return sum + (sec ? sec.price * h.shares : 0);
  }, CASH_UNINVESTED);
}

export const PORTFOLIO_TOTAL_VALUE = totalPortfolioValue();

export const PORTFOLIO_HISTORY_FULL: PricePoint[] = rebaseToFinalValue(
  generateDailySeries({
    seedKey: "portfolio-total",
    days: 730,
    startValue: PORTFOLIO_TOTAL_VALUE / 1.184,
    annualDriftPct: 9.6,
    annualVolPct: 11,
    benchmarkAnnualDriftPct: 10.2,
    benchmarkAnnualVolPct: 15,
  }),
  PORTFOLIO_TOTAL_VALUE,
);

export function portfolioHistory(timeframe: Timeframe): PricePoint[] {
  return historyForTimeframe(PORTFOLIO_HISTORY_FULL, timeframe, "portfolio-total");
}

export function changeOverTimeframe(
  history: PricePoint[],
): { dollarChange: number; pctChange: number } {
  if (history.length < 2) return { dollarChange: 0, pctChange: 0 };
  const first = history[0].value;
  const last = history[history.length - 1].value;
  return { dollarChange: last - first, pctChange: ((last - first) / first) * 100 };
}

// ---------------------------------------------------------------------------
// Financial intake / Finances
// ---------------------------------------------------------------------------

export const DEBTS: DebtItem[] = [];

/**
 * The starting intake for a brand-new user. Every money field is 0 on purpose —
 * pre-filling an income or expense figure quietly tells the user what we expect
 * them to earn and spend, and anchors them to a number that isn't theirs. The
 * only pre-set values are neutral policy defaults (4-month emergency fund,
 * 10-year horizon, medium tolerance, stable income) that the user can change.
 */
export const FINANCIAL_INTAKE: FinancialIntake = {
  monthlyIncome: 0,
  fixedMonthlyExpenses: 0,
  currentSavings: 0,
  emergencyFundTargetMonths: 4,
  debts: DEBTS,
  timeHorizonYears: 10,
  existingInvestmentsValue: 0,
  existingHoldings: [],
  statedRiskTolerance: "medium",
  incomeStability: "stable",
};

/** Total of everything the user told us they already own.
 *
 *  Reads the list rather than the denormalized total so it stays right for intakes
 *  saved by an older version of the app, which have neither field. */
export function existingInvestmentsTotal(intake: FinancialIntake): number {
  const holdings = intake.existingHoldings ?? [];
  if (holdings.length > 0) return holdings.reduce((s, h) => s + (h.value || 0), 0);
  return intake.existingInvestmentsValue || 0;
}

export function emergencyFundTarget(intake: FinancialIntake): number {
  return intake.fixedMonthlyExpenses * intake.emergencyFundTargetMonths;
}

export interface EmergencyFundStatus {
  target: number;
  /** Cash counted toward the fund — never more than the target itself. */
  funded: number;
  /** 0-1, capped at 1. Having extra cash doesn't make you "160% funded". */
  pct: number;
  /** Cash beyond the target, which is free to invest rather than reserved. */
  surplus: number;
  /** False until expenses are entered — there's nothing to size the fund against. */
  sized: boolean;
}

/**
 * A fund is either fully funded or it isn't. $10,000 against a $6,000 target is
 * "$6,000 of $6,000 (100%)" with $4,000 surplus — not "$10,000 of $6,000", which
 * reads like the target moved.
 */
export function emergencyFundStatus(intake: FinancialIntake): EmergencyFundStatus {
  const target = emergencyFundTarget(intake);
  if (target <= 0) {
    return { target: 0, funded: 0, pct: 0, surplus: intake.currentSavings, sized: false };
  }
  const funded = Math.min(intake.currentSavings, target);
  return {
    target,
    funded,
    pct: Math.min(1, funded / target),
    surplus: Math.max(0, intake.currentSavings - target),
    sized: true,
  };
}

export interface SafeToInvest {
  /** Dollars a month that can go into investments. */
  amount: number;
  /** Dollars a month that should go into the cash cushion first. */
  toEmergencyFund: number;
  /** Everything genuinely spare each month — the two above, added up. */
  spare: number;
  emergencyFundGap: number;
  hasHighInterestDebt: boolean;
  /** Why money is being held back. Empty when nothing is. */
  reasons: string[];
  /** One line explaining the split, when there is one. */
  splitNote?: string;
}

/**
 * How much is genuinely free each month, and how it should be divided between
 * finishing the emergency fund and investing.
 *
 * This used to return a flat $0 whenever the cushion was short by any amount at
 * all, which produced the absurd case of someone $16 from a $12,000 target being
 * told they could invest nothing. An unfinished cushion is a reason to split the
 * money, not to refuse to invest: the split leans hard toward cash when the fund
 * is nearly empty and evens out as it fills, so the safety net still gets built
 * first without putting the whole plan on hold for months.
 *
 * High-interest debt is different and still stops investing outright. Paying down
 * 22% APR is a guaranteed 22% return; no expected market return competes with
 * that, so splitting would be advising someone into a worse outcome.
 */
export function safeToInvest(intake: FinancialIntake): SafeToInvest {
  const efTarget = emergencyFundTarget(intake);
  const emergencyFundGap = Math.max(0, efTarget - intake.currentSavings);
  const highInterestDebt = intake.debts.filter((d) => d.apr >= 8);
  const hasHighInterestDebt = highInterestDebt.length > 0;
  const reasons: string[] = [];

  const discretionary = intake.monthlyIncome - intake.fixedMonthlyExpenses;
  // Never commit the last dollar: the buffer is what stops a plan from breaking
  // the first month something unexpected happens.
  const spare = Math.max(0, Math.round(discretionary * 0.7));

  if (hasHighInterestDebt) {
    reasons.push(
      `You're carrying ${highInterestDebt.map((d) => `${d.type} at ${d.apr}% APR`).join(", ")} — paying this down is a guaranteed return that beats what the market is expected to give you.`,
    );
    return {
      amount: 0,
      toEmergencyFund: 0,
      spare,
      emergencyFundGap,
      hasHighInterestDebt: true,
      reasons,
    };
  }

  if (emergencyFundGap > 0 && spare > 0) {
    const funded = efTarget > 0 ? Math.min(1, intake.currentSavings / efTarget) : 1;
    // Nearly empty cushion -> most of it goes to cash. Nearly full -> half and half.
    const cushionShare = funded < 0.25 ? 0.8 : funded < 0.6 ? 0.65 : 0.5;
    const toEmergencyFund = Math.min(emergencyFundGap, Math.round(spare * cushionShare));
    const amount = Math.max(0, spare - toEmergencyFund);
    const months = Math.ceil(emergencyFundGap / Math.max(1, toEmergencyFund));

    return {
      amount,
      toEmergencyFund,
      spare,
      emergencyFundGap,
      hasHighInterestDebt: false,
      reasons: [],
      splitNote:
        `Your cushion is $${emergencyFundGap.toLocaleString(undefined, { maximumFractionDigits: 0 })} short, so ` +
        `$${toEmergencyFund.toLocaleString()} a month goes there first — about ${months} month${months === 1 ? "" : "s"} ` +
        `to finish it — and the remaining $${amount.toLocaleString()} is invested. You don't have to wait to start.`,
    };
  }

  return {
    amount: spare,
    toEmergencyFund: 0,
    spare,
    emergencyFundGap: 0,
    hasHighInterestDebt: false,
    reasons: [],
  };
}

// ---------------------------------------------------------------------------
// Risk score
// ---------------------------------------------------------------------------

export const RISK_SCORE = 6; // 1-10 — matches the "medium" default in the intake

// Index 0 is unused padding so a score of 1 maps to index 1. Kept in sync with
// RISK_FACTORS in risk-scoring.ts, which owns the return/confidence numbers.
export const RISK_LABELS = [
  "Capital preservation",
  "Capital preservation",
  "Very conservative",
  "Conservative",
  "Moderately conservative",
  "Balanced",
  "Balanced growth",
  "Growth",
  "Aggressive growth",
  "Very aggressive",
  "Maximum growth",
] as const;

export function riskLabelForScore(score: number): string {
  return RISK_LABELS[Math.max(0, Math.min(10, Math.round(score)))];
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

/**
 * Illustrative goals for the static demo surfaces only — the weekly-email preview
 * and the chat widget's sample context.
 *
 * A real user's goal list starts EMPTY (see `goals-store.ts`). Seeding the app with
 * a house deposit and a retirement target the user never mentioned invents a
 * financial life for them, and then reports progress against it — which is worse
 * than showing nothing at all.
 */
export const SAMPLE_GOALS: Goal[] = [
  {
    id: "goal-house",
    name: "House down payment",
    targetAmount: 60000,
    currentAmount: 18400,
    allocationPct: 25,
    targetDate: isoDate(daysAgo(-5 * 365)),
    timeHorizonLabel: "5 years",
    linkedHoldingTickers: ["BND", "VTI"],
  },
  {
    id: "goal-retirement",
    name: "Retirement",
    targetAmount: 1_500_000,
    currentAmount: PORTFOLIO_TOTAL_VALUE,
    allocationPct: 60,
    targetDate: isoDate(daysAgo(-28 * 365)),
    timeHorizonLabel: "28 years",
    linkedHoldingTickers: ["VTI", "VXUS", "AAPL", "MSFT"],
  },
  {
    id: "goal-emergency",
    name: "Emergency fund",
    targetAmount: emergencyFundTarget(FINANCIAL_INTAKE),
    currentAmount: FINANCIAL_INTAKE.currentSavings,
    allocationPct: 0,
    targetDate: isoDate(daysAgo(-180)),
    timeHorizonLabel: "6 months",
    linkedHoldingTickers: [],
  },
];

// ---------------------------------------------------------------------------
// Watchlist
// ---------------------------------------------------------------------------

export const WATCHLIST_TICKERS: string[] = ["NVDA", "JNJ", "MUB", "US10Y"];

// ---------------------------------------------------------------------------
// Activity feed
// ---------------------------------------------------------------------------

export const ACTIVITY_FEED: ActivityEvent[] = [
  {
    id: "act-1",
    date: isoDate(daysAgo(1)),
    type: "market_move",
    title: "NVDA moved +3.5% today",
    why: "Chipmaker earnings across the sector beat expectations, lifting AI-related stocks broadly.",
  },
  {
    id: "act-2",
    date: isoDate(daysAgo(6)),
    type: "deposit",
    title: "Deposited $600 — auto-invested per your allocation",
    why: "Your scheduled monthly contribution was split across your target allocation (VTI, VXUS, BND).",
  },
  {
    id: "act-3",
    date: isoDate(daysAgo(14)),
    type: "recommendation",
    title: "Added VNQ (4% allocation)",
    why: "Suggested to add a small real-estate sleeve for diversification, consistent with your Balanced risk profile.",
  },
  {
    id: "act-4",
    date: isoDate(daysAgo(30)),
    type: "goal",
    title: "House down payment goal created",
    why: "You set a 5-year goal to save $60,000 — we'll weight new contributions toward lower-volatility holdings as the date approaches.",
  },
];

// ---------------------------------------------------------------------------
// News
// ---------------------------------------------------------------------------

export const NEWS: NewsItem[] = [
  {
    id: "news-1",
    ticker: "NVDA",
    headline: "Data center demand remains strong heading into next quarter",
    summary:
      "Major cloud providers reaffirmed capital expenditure plans focused on AI infrastructure, a tailwind for chip demand.",
    date: isoDate(daysAgo(1)),
    source: "Market Wire",
  },
  {
    id: "news-2",
    ticker: "VTI",
    headline: "U.S. equity markets steady after mixed jobs report",
    summary:
      "Broad indices were little changed as investors weighed a cooling labor market against steady consumer spending.",
    date: isoDate(daysAgo(2)),
    source: "Market Wire",
  },
  {
    id: "news-3",
    ticker: "BND",
    headline: "Fed signals patience on further rate moves",
    summary:
      "Bond yields held steady after policymakers indicated no urgency to cut rates further in the near term.",
    date: isoDate(daysAgo(3)),
    source: "Market Wire",
  },
  {
    id: "news-4",
    ticker: "AAPL",
    headline: "Services segment continues double-digit growth",
    summary:
      "Subscription and App Store revenue again outpaced hardware sales growth in the latest reporting period.",
    date: isoDate(daysAgo(5)),
    source: "Market Wire",
  },
];

// ---------------------------------------------------------------------------
// User profile
// ---------------------------------------------------------------------------

export const USER_PROFILE: UserProfile = {
  name: "Alex Rivera",
  email: "noahswaminathan@gmail.com",
  riskScore: RISK_SCORE,
  riskLabel: riskLabelForScore(RISK_SCORE) as UserProfile["riskLabel"],
  onboardingComplete: true,
  notificationPrefs: {
    weeklyEmail: true,
    proactiveNudges: false,
    downturnCheckIns: true,
  },
};

export interface AllocationBucket {
  label: string;
  value: number;
  pct: number;
}

export function assetAllocation(): AllocationBucket[] {
  const total = PORTFOLIO_TOTAL_VALUE;
  const buckets: Record<string, number> = { Stocks: 0, Bonds: 0, "Real Estate": 0, Cash: CASH_UNINVESTED };
  for (const h of HOLDINGS) {
    const sec = getSecurity(h.ticker);
    if (!sec) continue;
    const value = sec.price * h.shares;
    if (sec.ticker === "VNQ") buckets["Real Estate"] += value;
    else if (sec.type === "bond") buckets["Bonds"] += value;
    else buckets["Stocks"] += value;
  }
  return Object.entries(buckets)
    .filter(([, value]) => value > 0)
    .map(([label, value]) => ({
      label,
      value,
      pct: (value / total) * 100,
    }));
}

export function topHoldings(n = 5) {
  return [...HOLDINGS]
    .map((h) => {
      const sec = getSecurity(h.ticker)!;
      const value = sec.price * h.shares;
      return { holding: h, security: sec, value };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, n);
}
