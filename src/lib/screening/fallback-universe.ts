// A curated stand-in universe used when no Polygon key is configured, or while the
// live full-market screen is still warming up behind the rate limiter. These are
// real tickers with plausible-but-not-live statistics, which is why every surface
// that renders them shows a "Sample data" badge — nothing here should ever be
// presented to the user as a live market read.
import type { MarketRow } from "@/lib/market-data/universe";
import type { SecurityType } from "@/lib/types";

interface Seed {
  ticker: string;
  name: string;
  type: SecurityType;
  price: number;
  dollarVolume: number;
  atrPct: number;
  ret1M: number;
  ret3M: number;
  ret12M: number;
}

const SEEDS: Seed[] = [
  // --- Broad US core ---
  { ticker: "VTI", name: "Vanguard Total Stock Market ETF", type: "fund", price: 322.4, dollarVolume: 980_000_000, atrPct: 0.9, ret1M: 1.8, ret3M: 5.1, ret12M: 12.4 },
  { ticker: "VOO", name: "Vanguard S&P 500 ETF", type: "fund", price: 588.1, dollarVolume: 2_100_000_000, atrPct: 0.9, ret1M: 1.9, ret3M: 5.4, ret12M: 13.1 },
  { ticker: "SPY", name: "SPDR S&P 500 ETF Trust", type: "fund", price: 640.2, dollarVolume: 28_000_000_000, atrPct: 0.9, ret1M: 1.9, ret3M: 5.3, ret12M: 12.9 },
  { ticker: "ITOT", name: "iShares Core S&P Total US Stock Market ETF", type: "fund", price: 138.9, dollarVolume: 190_000_000, atrPct: 0.9, ret1M: 1.8, ret3M: 5.0, ret12M: 12.3 },

  // --- International ---
  { ticker: "VXUS", name: "Vanguard Total International Stock ETF", type: "fund", price: 74.3, dollarVolume: 520_000_000, atrPct: 0.8, ret1M: 1.2, ret3M: 4.2, ret12M: 9.6 },
  { ticker: "VEA", name: "Vanguard FTSE Developed Markets ETF", type: "fund", price: 57.8, dollarVolume: 610_000_000, atrPct: 0.8, ret1M: 1.1, ret3M: 4.0, ret12M: 9.1 },
  { ticker: "IEMG", name: "iShares Core MSCI Emerging Markets ETF", type: "fund", price: 63.4, dollarVolume: 480_000_000, atrPct: 1.1, ret1M: 1.6, ret3M: 5.8, ret12M: 11.2 },

  // --- Core bonds ---
  { ticker: "BND", name: "Vanguard Total Bond Market ETF", type: "bond", price: 74.6, dollarVolume: 460_000_000, atrPct: 0.3, ret1M: 0.3, ret3M: 1.1, ret12M: 4.2 },
  { ticker: "AGG", name: "iShares Core U.S. Aggregate Bond ETF", type: "bond", price: 100.8, dollarVolume: 720_000_000, atrPct: 0.3, ret1M: 0.3, ret3M: 1.0, ret12M: 4.1 },

  // --- Short-term bonds ---
  { ticker: "BSV", name: "Vanguard Short-Term Bond ETF", type: "bond", price: 78.1, dollarVolume: 130_000_000, atrPct: 0.15, ret1M: 0.2, ret3M: 0.9, ret12M: 4.6 },
  { ticker: "SHY", name: "iShares 1-3 Year Treasury Bond ETF", type: "bond", price: 83.7, dollarVolume: 340_000_000, atrPct: 0.12, ret1M: 0.2, ret3M: 0.8, ret12M: 4.4 },
  { ticker: "BIL", name: "SPDR Bloomberg 1-3 Month T-Bill ETF", type: "bond", price: 91.6, dollarVolume: 290_000_000, atrPct: 0.04, ret1M: 0.3, ret3M: 1.0, ret12M: 4.9 },

  // --- Dividend / quality / value ---
  { ticker: "SCHD", name: "Schwab US Dividend Equity ETF", type: "fund", price: 28.4, dollarVolume: 380_000_000, atrPct: 0.8, ret1M: 1.1, ret3M: 3.4, ret12M: 8.8 },
  { ticker: "VYM", name: "Vanguard High Dividend Yield ETF", type: "fund", price: 138.2, dollarVolume: 210_000_000, atrPct: 0.8, ret1M: 1.0, ret3M: 3.2, ret12M: 9.3 },
  { ticker: "VTV", name: "Vanguard Value ETF", type: "fund", price: 186.5, dollarVolume: 240_000_000, atrPct: 0.8, ret1M: 0.9, ret3M: 3.0, ret12M: 8.5 },

  // --- Growth ---
  { ticker: "VUG", name: "Vanguard Growth ETF", type: "fund", price: 462.8, dollarVolume: 340_000_000, atrPct: 1.2, ret1M: 2.6, ret3M: 7.9, ret12M: 18.7 },
  { ticker: "QQQ", name: "Invesco QQQ Trust (Nasdaq-100 Index)", type: "fund", price: 612.4, dollarVolume: 18_000_000_000, atrPct: 1.3, ret1M: 2.8, ret3M: 8.4, ret12M: 19.9 },
  { ticker: "SMH", name: "VanEck Semiconductor ETF", type: "fund", price: 318.7, dollarVolume: 890_000_000, atrPct: 2.1, ret1M: 4.1, ret3M: 12.6, ret12M: 27.4 },

  // --- Real estate ---
  { ticker: "VNQ", name: "Vanguard Real Estate ETF", type: "fund", price: 94.8, dollarVolume: 180_000_000, atrPct: 1.0, ret1M: 0.6, ret3M: 2.1, ret12M: 5.4 },
  { ticker: "SCHH", name: "Schwab U.S. REIT ETF", type: "fund", price: 22.6, dollarVolume: 62_000_000, atrPct: 1.0, ret1M: 0.5, ret3M: 2.0, ret12M: 5.1 },

  // --- Individual companies ---
  { ticker: "AAPL", name: "Apple Inc.", type: "stock", price: 337.3, dollarVolume: 9_800_000_000, atrPct: 1.4, ret1M: 2.2, ret3M: 6.8, ret12M: 15.6 },
  { ticker: "MSFT", name: "Microsoft Corporation", type: "stock", price: 512.6, dollarVolume: 8_400_000_000, atrPct: 1.3, ret1M: 2.4, ret3M: 7.2, ret12M: 17.8 },
  { ticker: "NVDA", name: "NVIDIA Corporation", type: "stock", price: 214.9, dollarVolume: 24_000_000_000, atrPct: 2.8, ret1M: 5.4, ret3M: 14.2, ret12M: 41.3 },
  { ticker: "GOOGL", name: "Alphabet Inc. Class A", type: "stock", price: 241.7, dollarVolume: 5_600_000_000, atrPct: 1.6, ret1M: 2.9, ret3M: 8.1, ret12M: 21.4 },
  { ticker: "AMZN", name: "Amazon.com, Inc.", type: "stock", price: 268.4, dollarVolume: 6_900_000_000, atrPct: 1.7, ret1M: 2.1, ret3M: 6.4, ret12M: 16.9 },
  { ticker: "META", name: "Meta Platforms, Inc.", type: "stock", price: 743.2, dollarVolume: 5_200_000_000, atrPct: 1.9, ret1M: 3.1, ret3M: 9.4, ret12M: 24.6 },
  { ticker: "AVGO", name: "Broadcom Inc.", type: "stock", price: 398.6, dollarVolume: 4_100_000_000, atrPct: 2.2, ret1M: 3.8, ret3M: 11.2, ret12M: 29.8 },
  { ticker: "JNJ", name: "Johnson & Johnson", type: "stock", price: 168.4, dollarVolume: 1_100_000_000, atrPct: 0.9, ret1M: 0.7, ret3M: 2.4, ret12M: 6.8 },
  { ticker: "JPM", name: "JPMorgan Chase & Co.", type: "stock", price: 312.8, dollarVolume: 2_300_000_000, atrPct: 1.2, ret1M: 1.6, ret3M: 5.2, ret12M: 14.2 },
  { ticker: "COST", name: "Costco Wholesale Corporation", type: "stock", price: 986.4, dollarVolume: 1_700_000_000, atrPct: 1.1, ret1M: 1.4, ret3M: 4.6, ret12M: 13.7 },
  { ticker: "TSLA", name: "Tesla, Inc.", type: "stock", price: 402.1, dollarVolume: 19_000_000_000, atrPct: 3.6, ret1M: 4.8, ret3M: 9.1, ret12M: 18.2 },
  { ticker: "AMD", name: "Advanced Micro Devices, Inc.", type: "stock", price: 187.3, dollarVolume: 4_800_000_000, atrPct: 3.1, ret1M: 4.2, ret3M: 10.8, ret12M: 22.9 },
  { ticker: "NFLX", name: "Netflix, Inc.", type: "stock", price: 1_142.7, dollarVolume: 3_400_000_000, atrPct: 2.3, ret1M: 2.7, ret3M: 8.8, ret12M: 26.1 },
  { ticker: "V", name: "Visa Inc.", type: "stock", price: 372.9, dollarVolume: 1_900_000_000, atrPct: 1.1, ret1M: 1.3, ret3M: 4.4, ret12M: 12.6 },
  { ticker: "UNH", name: "UnitedHealth Group Incorporated", type: "stock", price: 428.6, dollarVolume: 2_100_000_000, atrPct: 1.5, ret1M: 0.9, ret3M: 3.1, ret12M: 7.4 },
  { ticker: "XOM", name: "Exxon Mobil Corporation", type: "stock", price: 129.4, dollarVolume: 1_800_000_000, atrPct: 1.3, ret1M: 1.1, ret3M: 3.8, ret12M: 9.2 },
];

export const FALLBACK_UNIVERSE: MarketRow[] = SEEDS.map((s) => ({
  ticker: s.ticker,
  name: s.name,
  type: s.type,
  price: s.price,
  open: s.price * 0.996,
  high: s.price * (1 + s.atrPct / 200),
  low: s.price * (1 - s.atrPct / 200),
  volume: s.dollarVolume / s.price,
  dollarVolume: s.dollarVolume,
  // Sample data is steady by construction, so the average matches the day.
  avgDollarVolume: s.dollarVolume,
  trades: Math.round(s.dollarVolume / 40_000),
  dayRangePct: s.atrPct,
  gapPct: 0,
  relVolume: 1,
  atrPct: s.atrPct,
  ret1M: s.ret1M,
  ret3M: s.ret3M,
  ret12M: s.ret12M,
}));
