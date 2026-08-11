// What industry a company is actually in.
//
// Diversification that ignores sector isn't diversification: a momentum screen run
// over the whole market in a good year for chips will happily hand back four
// semiconductor companies and call it a portfolio. Knowing the sector is what lets
// the screener refuse the second one.
//
// Two sources, in order of trust:
//
//   1. Polygon's per-ticker reference, which carries a SIC description. Accurate,
//      but one request per ticker — so it is fetched only for finalists, cached for
//      a month, and NEVER blocks a recommendation.
//   2. The company's own name. "First Republic Bancorp" and "Vertex Pharmaceuticals"
//      say what they are; roughly half of US listings do. Instant and free, so it's
//      what fills in until (1) has warmed.
import "server-only";
import { fetchUpstream } from "./fetch-upstream";
import { cached, peek } from "./cache";
import { estimatedWaitMs, scheduled } from "./rate-limit";

const BASE = "https://api.polygon.io";
const MONTH_MS = 30 * 86_400_000;

export type Sector =
  | "Technology"
  | "Semiconductors"
  | "Health care"
  | "Financials"
  | "Energy"
  | "Consumer"
  | "Industrials"
  | "Communications"
  | "Real estate"
  | "Utilities"
  | "Materials"
  | "Unknown";

/** SIC descriptions are free text, so they're matched rather than looked up. */
const SIC_PATTERNS: Array<[RegExp, Sector]> = [
  [/semiconductor|electronic components|printed circuit/i, "Semiconductors"],
  [/computer|software|prepackaged|data processing|information retrieval|services-comp/i, "Technology"],
  [/pharmaceutical|biological|medicinal|surgical|medical|health|hospital|dental|diagnostic/i, "Health care"],
  [/bank|credit|finance|insurance|security broker|investor|asset manage|savings instit|title/i, "Financials"],
  [/petroleum|oil|gas|drilling|coal|energy|pipeline/i, "Energy"],
  [/real estate|reit|land subdivid|operators of/i, "Real estate"],
  [/electric services|water supply|natural gas distrib|utilit|cogeneration/i, "Utilities"],
  [/telephone|telecommunic|broadcast|cable|motion picture|publishing|advertis|television/i, "Communications"],
  [/retail|food|beverage|apparel|restaurant|grocery|household|tobacco|footwear|toys|hotel/i, "Consumer"],
  [/chemical|steel|mining|gold|copper|paper|cement|glass|plastics|fertilizer|metal/i, "Materials"],
  [/machinery|aircraft|motor vehicle|construction|transportation|trucking|railroad|air ?transport|engineering|industrial|defense|ordnance/i, "Industrials"],
];

/** Company names that give the game away. Ordered so specific beats general. */
const NAME_PATTERNS: Array<[RegExp, Sector]> = [
  [/\b(semiconductor|micro ?devices|microchip|photonics|lithograph)\b/i, "Semiconductors"],
  [/\b(pharmaceutical|pharma|biosciences|bioscience|biotech|therapeutic|genomic|health ?care|healthcare|medical|medicine|hospital|labs?|laboratories|surgical|diagnostics|oncology)\b/i, "Health care"],
  [/\b(bancorp|bancshares|bank|banc|financial|capital|insurance|assurance|holdings? corp|credit|savings|mutual|asset management|securities|exchange)\b/i, "Financials"],
  [/\b(petroleum|oil|midstream|energy|drilling|resources|natural gas|pipeline|refining)\b/i, "Energy"],
  [/\b(realty|properties|property|real estate|reit|residential|storage trust)\b/i, "Real estate"],
  [/\b(electric|power|utilities|water works|gas company)\b/i, "Utilities"],
  [/\b(communications|telecom|broadcasting|media|networks?|entertainment|studios|wireless|broadband|streaming|netflix)\b/i, "Communications"],
  [/\b(software|technolog|systems|cyber|cloud|data|digital|computing|robotics|interactive|platforms?|meta|alphabet|microsoft)\b/i, "Technology"],
  [/\b(chemical|steel|mining|gold|copper|materials|paper|packaging|cement|lithium)\b/i, "Materials"],
  [/\b(airlines|motors|automotive|aerospace|industries|manufacturing|machinery|logistics|freight|transport|railway|rail|construction|engineering|defense)\b/i, "Industrials"],
  [/\b(brands|foods|beverage|restaurants|stores|retail|apparel|market|grocery|consumer|hotels|resorts|cruise|coffee|beauty|wholesale|warehouse|costco|walmart)\b/i, "Consumer"],
];

/**
 * The large US companies whose names give nothing away.
 *
 * "KLA Corporation" and "Caterpillar Inc." are not going to be classified by any
 * keyword rule, and those are exactly the names a momentum screen surfaces — which
 * is how a portfolio ended up holding KLA and Applied Materials, two semiconductor
 * equipment makers, as its two "diversified" growth picks. A hundred hand-checked
 * tickers costs nothing at runtime and covers most of what the screen can pick,
 * given the individual sleeves require $400M+ of daily volume.
 */
const TICKER_SECTORS: Record<string, Sector> = {
  NVDA: "Semiconductors", AMD: "Semiconductors", INTC: "Semiconductors",
  AVGO: "Semiconductors", QCOM: "Semiconductors", TXN: "Semiconductors",
  MU: "Semiconductors", AMAT: "Semiconductors", LRCX: "Semiconductors",
  KLAC: "Semiconductors", ADI: "Semiconductors", NXPI: "Semiconductors",
  MRVL: "Semiconductors", ON: "Semiconductors", ARM: "Semiconductors",
  TSM: "Semiconductors", ASML: "Semiconductors", SNDK: "Semiconductors",

  AAPL: "Technology", MSFT: "Technology", ORCL: "Technology", CRM: "Technology",
  ADBE: "Technology", NOW: "Technology", INTU: "Technology", IBM: "Technology",
  PANW: "Technology", SNOW: "Technology", DDOG: "Technology", CRWD: "Technology",
  SHOP: "Technology", UBER: "Technology", ABNB: "Technology", PLTR: "Technology",
  DELL: "Technology", HPQ: "Technology", SMCI: "Technology", TEAM: "Technology",
  MSTR: "Technology", CART: "Technology", APP: "Technology",

  GOOGL: "Communications", GOOG: "Communications", META: "Communications",
  NFLX: "Communications", DIS: "Communications", CMCSA: "Communications",
  T: "Communications", VZ: "Communications", TMUS: "Communications",
  SPOT: "Communications", EA: "Communications", RBLX: "Communications",

  AMZN: "Consumer", TSLA: "Consumer", WMT: "Consumer", COST: "Consumer",
  HD: "Consumer", MCD: "Consumer", NKE: "Consumer", SBUX: "Consumer",
  TGT: "Consumer", LOW: "Consumer", KO: "Consumer", PEP: "Consumer",
  PG: "Consumer", PM: "Consumer", MO: "Consumer", MDLZ: "Consumer",
  CL: "Consumer", KMB: "Consumer", GIS: "Consumer", LULU: "Consumer",
  CMG: "Consumer", DASH: "Consumer", BROS: "Consumer", FLUT: "Consumer",

  JPM: "Financials", BAC: "Financials", WFC: "Financials", GS: "Financials",
  MS: "Financials", C: "Financials", SCHW: "Financials", BLK: "Financials",
  AXP: "Financials", V: "Financials", MA: "Financials", PYPL: "Financials",
  COIN: "Financials", BRKB: "Financials", SPGI: "Financials", CB: "Financials",
  PGR: "Financials", MMC: "Financials", HOOD: "Financials",

  UNH: "Health care", JNJ: "Health care", LLY: "Health care", PFE: "Health care",
  MRK: "Health care", ABBV: "Health care", TMO: "Health care", ABT: "Health care",
  DHR: "Health care", AMGN: "Health care", GILD: "Health care", BMY: "Health care",
  CVS: "Health care", ISRG: "Health care", VRTX: "Health care", REGN: "Health care",
  MDT: "Health care", SYK: "Health care", BSX: "Health care", HALO: "Health care",

  XOM: "Energy", CVX: "Energy", COP: "Energy", SLB: "Energy", EOG: "Energy",
  PSX: "Energy", MPC: "Energy", VLO: "Energy", OXY: "Energy", WMB: "Energy",

  CAT: "Industrials", DE: "Industrials", BA: "Industrials", HON: "Industrials",
  GE: "Industrials", RTX: "Industrials", LMT: "Industrials", UPS: "Industrials",
  UNP: "Industrials", FDX: "Industrials", MMM: "Industrials", EMR: "Industrials",
  ETN: "Industrials", PH: "Industrials", CSX: "Industrials", NOC: "Industrials",
  GD: "Industrials", ITW: "Industrials",

  LIN: "Materials", SHW: "Materials", FCX: "Materials", NEM: "Materials",
  NUE: "Materials", DOW: "Materials", APD: "Materials",

  NEE: "Utilities", DUK: "Utilities", SO: "Utilities", D: "Utilities",
  AEP: "Utilities", EXC: "Utilities", SRE: "Utilities",

  AMT: "Real estate", PLD: "Real estate", EQIX: "Real estate", SPG: "Real estate",
  O: "Real estate", PSA: "Real estate", CCI: "Real estate",
};

/** Best guess without spending a request: the curated table first, then the name. */
export function sectorFromName(name: string, ticker?: string): Sector {
  if (ticker) {
    const known = TICKER_SECTORS[ticker.toUpperCase()];
    if (known) return known;
  }
  for (const [pattern, sector] of NAME_PATTERNS) {
    if (pattern.test(name)) return sector;
  }
  return "Unknown";
}

/**
 * The sector to diversify on, from every source, in order of usefulness.
 *
 * The curated table deliberately outranks the official SIC code. SIC files Lam
 * Research under "special industry machinery" — accurate as industrial
 * classification, and useless here: it moves with chip capex exactly like KLA, and
 * trusting SIC let both into one portfolio as "different industries". What this
 * function is actually asked is "would these two fall together", and for that, a
 * hand-checked answer beats a bureaucratic one.
 */
export function resolveSector(
  ticker: string,
  name: string,
  cached: Record<string, Sector> = {},
): Sector {
  const curated = TICKER_SECTORS[ticker.toUpperCase()];
  if (curated) return curated;
  const fromCache = cached[ticker.toUpperCase()];
  if (fromCache && fromCache !== "Unknown") return fromCache;
  return sectorFromName(name, ticker);
}

function sectorFromSic(sic: string): Sector {
  for (const [pattern, sector] of SIC_PATTERNS) {
    if (pattern.test(sic)) return sector;
  }
  return "Unknown";
}

interface DetailsResponse {
  results?: { sic_description?: string; sic_code?: string };
}

function cacheKey(ticker: string): string {
  return `sector-${ticker.toUpperCase()}`;
}

async function fetchSector(ticker: string): Promise<Sector | null> {
  const key = process.env.POLYGON_API_KEY?.trim();
  if (!key) return null;
  const data = await scheduled(
    async () => {
      const res = await fetchUpstream(
        `${BASE}/v3/reference/tickers/${encodeURIComponent(ticker.toUpperCase())}?apiKey=${key}`,
        { cache: "no-store" },
      );
      if (!res?.ok) return null;
      return (await res.json()) as DetailsResponse;
    },
    // Deadlined: a sector label is a nice-to-have, and callers already handle null.
    // Without this, a request awaiting it could sit in the bulk queue indefinitely.
    { priority: "bulk", timeoutMs: 6_000 },
  );
  const sic = data?.results?.sic_description;
  if (!sic) return null;
  return sectorFromSic(sic);
}

/**
 * Sectors already on disk, returned instantly. Anything not cached comes back
 * missing rather than waiting — the caller falls back to the name heuristic.
 */
export async function knownSectors(tickers: string[]): Promise<Record<string, Sector>> {
  const out: Record<string, Sector> = {};
  await Promise.all(
    tickers.map(async (t) => {
      const hit = await peek<Sector>(cacheKey(t));
      if (hit) out[t.toUpperCase()] = hit.value;
    }),
  );
  return out;
}

/**
 * Fills the cache for a few tickers in the background.
 *
 * NOT called on the recommendation path. The Polygon free tier gives the whole app
 * five requests a minute, and spending a dozen of them labelling industries starved
 * ticker search and per-holding news until both timed out. This exists for a future
 * paid tier, or a deliberate offline warm — and refuses to run when the request
 * queue is already backed up.
 */
export function warmSectors(tickers: string[], max = 3): void {
  if (estimatedWaitMs() > 1_000) return;
  for (const ticker of tickers.slice(0, max)) {
    void cached<Sector>(cacheKey(ticker), MONTH_MS, () => fetchSector(ticker));
  }
}
