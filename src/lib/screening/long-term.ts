// Long-term portfolio construction, screened against the entire US market.
//
// Three stages:
//   1. Profile — the user's whole financial picture is reduced to a handful of
//      tilts (how much volatility they can sit through, how much they need the
//      money to behave, how far ahead they're looking).
//   2. Sleeves — those tilts, plus what the user ALREADY owns, decide what kinds
//      of assets belong in the portfolio and in what proportion.
//   3. Selection — each sleeve is filled by ranking every qualifying US-listed
//      ticker on criteria weighted by that same profile, not by reading from a
//      hardcoded list.
//
// Stage 3 is where "everyone gets the same five ETFs" came from and where it was
// fixed. Candidates used to be scored on absolute values dominated by liquidity,
// which meant the largest fund in each sleeve won for every user alive. Scores are
// now percentile-ranked WITHIN the candidate set and weighted by the user's own
// profile, so a cautious three-year investor and an aggressive thirty-year one
// genuinely rank the same list differently — and get different portfolios.
//
// The output is ordered largest-weight-first so the user reads their portfolio in
// the order their money actually goes in.
import "server-only";
import type { SecurityType } from "@/lib/types";
import type { MarketRow, Universe } from "@/lib/market-data/universe";
import { resolveSector, sectorFromName, type Sector } from "@/lib/market-data/sectors";
import { mulberry32, seedFromString } from "@/lib/seeded-random";
import { FALLBACK_UNIVERSE } from "./fallback-universe";

// ---------------------------------------------------------------------------
// Who we're building for
// ---------------------------------------------------------------------------

/** A position the user already holds, from anywhere — not just this app. */
export interface ExistingPosition {
  ticker: string;
  name: string;
  type: SecurityType;
  value: number;
}

export interface InvestorProfile {
  risk: number;
  /** Dollars going into the long-term sleeve. */
  amount: number;
  horizonYears: number;
  incomeStability: "unstable" | "somewhat stable" | "stable";
  /** Cash saved as a multiple of the emergency-fund target. 1 = exactly funded. */
  cushionRatio: number;
  /** Highest APR across any debt carried. 0 when debt-free. */
  highestDebtApr: number;
  existing: ExistingPosition[];
}

/**
 * The user's whole situation, boiled down to the four numbers that actually change
 * which securities get picked. Everything downstream reads these rather than
 * reaching back into the raw intake, so there is exactly one place where "what does
 * this fact about the user mean for their portfolio" is decided.
 */
interface Tilts {
  /** 0-1. How much volatility this person can genuinely sit through. */
  volatility: number;
  /** 0-1. How much the plan should favour steadiness over growth. */
  caution: number;
  /** 0-1. How much recent performance should matter versus the long record. */
  recency: number;
  /** 0-1. Preference for what has lagged over what has already run. */
  patience: number;
}

function tiltsFor(p: InvestorProfile): Tilts {
  const risk = clamp(p.risk, 1, 10);
  const riskPart = (risk - 1) / 9;
  const horizonPart = clamp((p.horizonYears - 2) / 18, 0, 1);

  // Unstable income is a real constraint on volatility, not a personality trait:
  // the risk is being forced to sell during a bad month, not disliking the dip.
  const incomePenalty =
    p.incomeStability === "unstable" ? 0.18 : p.incomeStability === "somewhat stable" ? 0.07 : 0;
  // Debt at a serious rate has the same effect for the same reason.
  const debtPenalty = p.highestDebtApr >= 8 ? 0.15 : p.highestDebtApr > 0 ? 0.05 : 0;
  // A deep cash cushion buys back some room — there's a buffer before anything
  // has to be sold.
  const cushionBonus = clamp((p.cushionRatio - 1) * 0.12, 0, 0.12);

  const volatility = clamp(
    riskPart * 0.6 + horizonPart * 0.4 - incomePenalty - debtPenalty + cushionBonus,
    0,
    1,
  );

  return {
    volatility,
    caution: 1 - volatility,
    // A three-year horizon has to care what is working now; a thirty-year one has
    // time for a long record to reassert itself.
    recency: clamp(1 - (p.horizonYears - 2) / 20, 0.1, 0.9),
    // Buying what has lagged only makes sense with both the runway to wait it out
    // and the tolerance to watch it keep lagging first.
    patience: clamp(horizonPart * 0.7 + riskPart * 0.3 - 0.35, 0, 0.7),
  };
}

// ---------------------------------------------------------------------------
// Sleeves
// ---------------------------------------------------------------------------

export type SleeveId =
  | "coreUS"
  | "international"
  | "bondsCore"
  | "bondsShort"
  | "dividend"
  | "growth"
  // Individual companies come in two temperaments, and which mix a portfolio gets
  // is the clearest expression of its owner's risk tolerance. Splitting them into
  // separate sleeves is what lets a 9/10 hold three volatile names and one steady
  // one while a 4/10 holds a single steady one — rather than both getting "some
  // stocks" and differing only in percentages.
  | "individualGrowth"
  | "individualSteady"
  | "realEstate";

interface SleeveSpec {
  label: string;
  type: SecurityType;
  /** Name patterns that identify a fund as belonging to this sleeve. */
  match: RegExp;
  /** Extra exclusions on top of the global leveraged/inverse filter. */
  exclude?: RegExp;
  minDollarVolume: number;
}

const SLEEVES: Record<SleeveId, SleeveSpec> = {
  coreUS: {
    label: "US core",
    type: "fund",
    match: /\b(s&p 500|total stock market|total market|core s&p|broad market|1000 index|3000 index|large.?cap index|us equity index)\b/i,
    // Equal-weight and single-sector funds are legitimate holdings, but they are not
    // "the whole US market" — they belong in the growth/dividend sleeves, not core.
    // Size-sliced funds are excluded for the same reason: "Core S&P Small-Cap"
    // matches the `core s&p` pattern above but is emphatically not a core holding.
    //
    // "screened" catches the values-screened index funds that have quietly dropped
    // the ESG label — "Xtrackers S&P 500 Scored & Screened ETF" is a fine holding
    // for someone who asked for one, and the wrong default for someone who asked
    // for the US market.
    exclude: /\b(equal weight|sector|esg|screened|socially|sustainab|hedged|covered|small.?cap|mid.?cap|micro.?cap|smallcap|midcap)\b/i,
    minDollarVolume: 25_000_000,
  },
  international: {
    label: "International",
    type: "fund",
    match: /\b(international|developed markets|emerging markets|ex.?u\.?s|world ex|global ex|eafe|all.?world)\b/i,
    minDollarVolume: 15_000_000,
  },
  bondsCore: {
    label: "Bonds",
    type: "bond",
    match: /\b(aggregate|total bond|core bond|intermediate|us bond|investment grade)\b/i,
    minDollarVolume: 10_000_000,
  },
  bondsShort: {
    label: "Short-term bonds",
    type: "bond",
    match: /\b(short|ultrashort|1-3|0-3|floating|t-bill|treasury bill|1-5 year)\b/i,
    minDollarVolume: 5_000_000,
  },
  dividend: {
    label: "Dividend & quality",
    type: "fund",
    match: /\b(dividend|high yield equity|quality|value)\b/i,
    exclude: /\b(bond|credit|junk|preferred)\b/i,
    minDollarVolume: 10_000_000,
  },
  growth: {
    label: "Growth",
    type: "fund",
    match: /\b(growth|nasdaq|innovation|technology|semiconductor|momentum)\b/i,
    minDollarVolume: 15_000_000,
  },
  individualGrowth: {
    label: "High-growth companies",
    type: "stock",
    match: /.*/,
    // Averaged over the week: only genuinely large, continuously-traded companies.
    minDollarVolume: 400_000_000,
  },
  individualSteady: {
    label: "Steady companies",
    type: "stock",
    match: /.*/,
    // Steadier names are held for consistency, so the liquidity bar is higher
    // still — these should be the kind of company you can always get out of.
    minDollarVolume: 600_000_000,
  },
  realEstate: {
    label: "Real estate",
    type: "fund",
    match: /\b(real estate|reit)\b/i,
    minDollarVolume: 5_000_000,
  },
};

/** Products that must never appear in a long-term buy-and-hold recommendation.
 *  Leveraged and inverse ETFs reset daily and decay when held — they are trading
 *  instruments, and putting one in a 10-year plan would be actively harmful. */
const DISQUALIFIED =
  /\b(2x|3x|-1x|ultra|ultrapro|inverse|bear|bull [0-9]|leveraged|daily|covered call|buffer|managed futures|volatility|vix|crypto|bitcoin|ether)\b/i;

// ---------------------------------------------------------------------------
// What the user already owns
// ---------------------------------------------------------------------------

/** Which sleeve an existing holding looks like it belongs to. */
function sleeveOfExisting(pos: ExistingPosition): SleeveId | null {
  // Any single company they already own counts against the steadier stock sleeve,
  // which is the one most likely to be crowded out by an existing position.
  if (pos.type === "stock") return "individualSteady";
  const order: SleeveId[] = [
    "realEstate",
    "bondsShort",
    "bondsCore",
    "international",
    "coreUS",
    "growth",
    "dividend",
  ];
  for (const id of order) {
    const spec = SLEEVES[id];
    if (spec.type === "bond" && pos.type !== "bond") continue;
    if (spec.type === "fund" && pos.type !== "fund") continue;
    if (spec.exclude?.test(pos.name)) continue;
    if (spec.match.test(pos.name)) return id;
  }
  // A fund we can't place still counts as broad equity exposure — treating it as
  // nothing would recommend a core fund to someone who already holds one.
  return pos.type === "bond" ? "bondsCore" : "coreUS";
}

interface Coverage {
  /** Existing dollars per sleeve. */
  bySleeve: Partial<Record<SleeveId, number>>;
  /** Existing dollars per sector, for the individual sleeve. */
  bySector: Partial<Record<Sector, number>>;
  /** Tickers the user already holds — never recommended again. */
  held: Set<string>;
  total: number;
}

function coverageOf(existing: ExistingPosition[]): Coverage {
  const bySleeve: Partial<Record<SleeveId, number>> = {};
  const bySector: Partial<Record<Sector, number>> = {};
  const held = new Set<string>();
  let total = 0;

  for (const pos of existing) {
    if (!pos.ticker || pos.value <= 0) continue;
    held.add(pos.ticker.toUpperCase());
    total += pos.value;
    const sleeve = sleeveOfExisting(pos);
    if (sleeve) bySleeve[sleeve] = (bySleeve[sleeve] ?? 0) + pos.value;
    if (pos.type === "stock") {
      const sector = sectorFromName(pos.name, pos.ticker);
      bySector[sector] = (bySector[sector] ?? 0) + pos.value;
    }
  }

  return { bySleeve, bySector, held, total };
}

// ---------------------------------------------------------------------------
// Target mix
// ---------------------------------------------------------------------------

interface Target {
  sleeve: SleeveId;
  pct: number;
  /** How many separate holdings fill this sleeve. */
  slots: number;
}

/**
 * The SHAPE of the portfolio: how many holdings, and how many of them are
 * individual companies of each temperament.
 *
 * This is where risk tolerance earns its keep. Previously risk moved the
 * percentages while everyone ended up owning roughly the same broad funds, so a
 * 3/10 and a 9/10 got portfolios that looked identical apart from the weights.
 * Concentration is itself a risk decision, and it runs the opposite way to
 * diversification:
 *
 *   cautious  -> many holdings, almost all of them funds. No single company can
 *                hurt you, and the whole thing moves like the market.
 *   aggressive -> few holdings, several of them individual companies. Each pick
 *                matters, which is the entire point and the entire danger.
 */
interface Shape {
  /** Total number of holdings to end up with. */
  positions: number;
  /** Individual companies chosen for growth — volatile, higher-upside. */
  growthNames: number;
  /** Individual companies chosen for consistency — larger, calmer. */
  steadyNames: number;
}

export function portfolioShape(risk: number, horizonYears: number, amount: number): Shape {
  const r = clamp(risk, 1, 10);

  // Concentration rises with risk. These are the counts the user actually sees.
  let positions: number;
  let growthNames: number;
  let steadyNames: number;

  if (r <= 3) {
    // Maximum spread, essentially no single-company risk.
    positions = 8;
    growthNames = 0;
    steadyNames = r >= 3 ? 1 : 0;
  } else if (r <= 4) {
    positions = 7;
    growthNames = 1;
    steadyNames = 1;
  } else if (r <= 6) {
    positions = 6;
    growthNames = 1;
    steadyNames = 1;
  } else if (r <= 8) {
    // Concentrated and deliberate: two names picked to move, two picked to hold
    // the line, and two funds underneath. Six rather than five because squeezing
    // four stock picks into five slots left room for exactly one fund, and the
    // international sleeve fell out of an "aggressive" plan entirely — losing
    // real diversification for no gain.
    positions = 6;
    growthNames = 2;
    steadyNames = 2;
  } else {
    positions = 6;
    growthNames = 3;
    steadyNames = 1;
  }

  // A short horizon overrides risk appetite for individual names specifically: a
  // single company can be down for three years for reasons that have nothing to do
  // with whether it was a good business to buy, and a 3-year horizon cannot wait
  // that out. Funds can; individual companies cannot.
  if (horizonYears <= 4) {
    growthNames = 0;
    steadyNames = Math.min(steadyNames, 1);
  } else if (horizonYears <= 7) {
    growthNames = Math.min(growthNames, 1);
  }

  // Money is the last constraint. Splitting $400 eight ways is eight $50 positions,
  // which is noise rather than diversification, and single companies need enough
  // behind them to be worth holding at all.
  const affordable = amount < 500 ? 3 : amount < 1_500 ? 5 : 8;
  positions = Math.min(positions, affordable);
  if (amount < 800) {
    growthNames = 0;
    steadyNames = 0;
  } else if (amount < 1_500) {
    growthNames = Math.min(growthNames, 1);
    steadyNames = Math.min(steadyNames, 1);
  }

  // At least one diversified fund underneath the stock picks, always. A plan made
  // entirely of individual companies isn't a long-term plan, whatever the risk
  // score says — this is the one place the model overrules the user's setting.
  const maxNames = Math.max(0, positions - 1);
  while (growthNames + steadyNames > maxNames) {
    if (growthNames >= steadyNames) growthNames -= 1;
    else steadyNames -= 1;
  }

  return { positions, growthNames, steadyNames };
}

/**
 * Risk and horizon set the stock/bond backbone; the rest of the user's situation
 * adjusts it, because a 2-year horizon at high risk tolerance is still a 2-year
 * horizon and unstable income is still unstable income. Amount decides how many
 * positions the mix is split into.
 */
export function targetMix(p: InvestorProfile, tilts: Tilts, shape: Shape): Target[] {
  const r = clamp(p.risk, 1, 10);

  // Equity share of the portfolio, before horizon adjustment.
  let equityPct = 20 + (r - 1) * 8; // risk 1 -> 20%, risk 10 -> 92%

  if (p.horizonYears <= 3) equityPct = Math.min(equityPct, 30);
  else if (p.horizonYears <= 5) equityPct = Math.min(equityPct, 55);
  else if (p.horizonYears <= 8) equityPct = Math.min(equityPct, 80);
  else if (p.horizonYears >= 15) equityPct = Math.min(100, equityPct + 8);

  // Someone whose income can vanish for a month needs more of the portfolio in
  // something they could sell on a bad day without locking in a big loss.
  if (p.incomeStability === "unstable") equityPct -= 10;
  else if (p.incomeStability === "somewhat stable") equityPct -= 4;
  // Carrying expensive debt is itself leverage; stacking equity risk on top of it
  // is how a bad year becomes a crisis.
  if (p.highestDebtApr >= 8) equityPct -= 8;
  // A cushion beyond the target is the opposite: room to take the long view.
  if (p.cushionRatio >= 1.5) equityPct += 5;
  equityPct = clamp(Math.round(equityPct), 10, 100);

  const bondPct = 100 - equityPct;
  // Short-dated bonds aren't only for short horizons — they carry much less
  // interest-rate risk than core bonds, so a large bond allocation is better held
  // across both than piled into one fund. Without this floor a cautious investor
  // with a long horizon got a single 64% bond position and a four-holding
  // "diversified" portfolio.
  const shortBondShare =
    p.horizonYears <= 5 ? 0.7 : p.horizonYears <= 10 ? 0.35 : bondPct >= 30 ? 0.3 : 0;

  const targets: Target[] = [];
  if (bondPct > 0) {
    const short = Math.round(bondPct * shortBondShare);
    const core = bondPct - short;
    if (core >= 4) targets.push({ sleeve: "bondsCore", pct: core, slots: 1 });
    if (short >= 4) targets.push({ sleeve: "bondsShort", pct: short, slots: 1 });
  }

  // Individual companies take a share of the equity side that scales with how many
  // of them the shape calls for. Each growth name carries more weight than each
  // steady one — that concentration is the risk being taken deliberately.
  const growthNameShare = shape.growthNames * (r >= 9 ? 0.14 : r >= 7 ? 0.11 : 0.07);
  const steadyNameShare = shape.steadyNames * (r >= 7 ? 0.09 : 0.07);
  const canGrow = r >= 5 && p.horizonYears >= 6;

  const shares: Array<[SleeveId, number]> = [
    ["coreUS", 0.55],
    ["international", 0.25],
    // The income sleeve isn't only for cautious investors: anyone who needs the
    // portfolio to behave — thin cushion, shaky income, near-term horizon — is
    // better served by companies that pay while you wait.
    ["dividend", tilts.caution >= 0.55 ? 0.2 : tilts.caution >= 0.4 ? 0.1 : 0],
    ["growth", canGrow ? (r >= 8 ? 0.22 : 0.14) : 0],
    ["individualGrowth", growthNameShare],
    ["individualSteady", steadyNameShare],
    // Property earns rent-driven income and moves differently from the rest — it
    // belongs in a cautious portfolio at least as much as an aggressive one, and
    // it's one of the few extra sleeves available to spread a low-risk plan wider.
    ["realEstate", p.amount >= 2_000 ? 0.06 : 0],
  ];

  const sum = shares.reduce((s, [, share]) => s + share, 0);
  for (const [sleeve, share] of shares) {
    if (share <= 0) continue;
    const pct = Math.round((equityPct * share) / sum);
    const slots =
      sleeve === "individualGrowth"
        ? shape.growthNames
        : sleeve === "individualSteady"
          ? shape.steadyNames
          : 1;
    // A stock sleeve has to be big enough that each name is a real position.
    if (pct >= 4 * slots) targets.push({ sleeve, pct, slots });
  }

  return capSingleNames(trimToPositions(targets, shape.positions), r);
}

/**
 * Stops any one company from becoming the portfolio.
 *
 * Trimming redistributes dropped sleeves into the survivors and then renormalizes,
 * which quietly inflated whatever was left. At risk 7 that produced a 29% and a 28%
 * position in two individual stocks — 57% of a "diversified plan" riding on two
 * companies, which nobody asked for and no risk score justifies. The excess goes
 * back to the broadest fund in the plan.
 */
function capSingleNames(targets: Target[], risk: number): Target[] {
  // Even at maximum risk tolerance, one company is one bankruptcy.
  const perName = risk >= 9 ? 15 : risk >= 7 ? 12 : 8;
  const isName = (t: Target) =>
    t.sleeve === "individualGrowth" || t.sleeve === "individualSteady";

  const host =
    targets.find((t) => t.sleeve === "coreUS") ??
    targets.find((t) => !isName(t)) ??
    null;
  if (!host) return targets;

  let reclaimed = 0;
  const capped = targets.map((t) => {
    if (!isName(t)) return t;
    const max = perName * t.slots;
    if (t.pct <= max) return t;
    reclaimed += t.pct - max;
    return { ...t, pct: max };
  });

  if (reclaimed === 0) return capped;
  return capped.map((t) => (t.sleeve === host.sleeve ? { ...t, pct: t.pct + reclaimed } : t));
}

const BOND_SLEEVES: SleeveId[] = ["bondsCore", "bondsShort"];

/**
 * Drops the smallest sleeves down to `max` positions, folding each dropped sleeve's
 * weight into the largest survivor OF THE SAME ASSET CLASS.
 *
 * Renormalizing globally instead would quietly change the plan: dropping a 10% bond
 * sleeve and rescaling everything pushes the remaining bond sleeve from 30% to 37%,
 * so a user with less money ends up with a more conservative mix than their risk
 * score actually calls for. The stock/bond ratio has to survive the trim.
 *
 * Which is why each asset class present in the original targets gets a reserved
 * slot before the rest are filled by size. Taking the top `max` by weight alone
 * looked right until a small-amount, low-risk plan arrived with a 56% and a 24%
 * bond sleeve above three single-digit equity sleeves: at max=2 every equity
 * sleeve was dropped and its weight folded into bonds, handing someone a 100%
 * bond portfolio when the model had said 20% equity. Silently overriding the
 * stock/bond decision is exactly what this function exists to prevent.
 */
function trimToPositions(targets: Target[], max: number): Target[] {
  const sorted = [...targets].sort((a, b) => b.pct - a.pct);
  // A sleeve holding three names counts as three positions, not one.
  const held = (list: Target[]) => list.reduce((s, t) => s + t.slots, 0);
  if (held(sorted) <= max) return round100(sorted);

  const isBond = (t: Target) => BOND_SLEEVES.includes(t.sleeve);
  const isName = (t: Target) =>
    t.sleeve === "individualGrowth" || t.sleeve === "individualSteady";
  const kept: Target[] = [];

  // The individual-company sleeves are reserved FIRST.
  //
  // Filling by weight alone dropped them every time: they are deliberately the
  // smallest positions in the portfolio, so an 8% growth sleeve lost its slot to a
  // 19% international fund — and a user who set risk to 9 got a portfolio of four
  // ETFs, which is exactly the complaint that started this. If the shape asked for
  // individual names, they are not optional.
  for (const t of sorted) {
    if (isName(t) && held(kept) + t.slots <= max) kept.push(t);
  }

  // Then one slot per asset class, largest of each.
  const largestBond = sorted.find((t) => isBond(t) && !kept.includes(t));
  const largestEquity = sorted.find((t) => !isBond(t) && !isName(t));
  if (largestEquity && held(kept) + largestEquity.slots <= max) kept.push(largestEquity);
  if (largestBond && held(kept) + largestBond.slots <= max) kept.push(largestBond);

  // Then fill by weight, counting each sleeve's slots against the budget.
  for (const t of sorted) {
    if (kept.includes(t)) continue;
    if (held(kept) + t.slots > max) continue;
    kept.push(t);
  }

  for (const d of sorted) {
    if (kept.includes(d)) continue;
    const host = kept.find((k) => isBond(k) === isBond(d)) ?? kept[0];
    host.pct += d.pct;
  }

  return round100(kept);
}

/**
 * Hands the weight of a sleeve nothing could fill to the sleeves that survived.
 *
 * A target that finds no eligible holding used to be skipped outright, and its share
 * of the money went nowhere: the plan told the user their whole monthly amount was
 * invested while presenting picks that added up to 46%. Which sleeve comes up empty
 * is not the user's doing — it depends on what the market data happens to contain —
 * so the money has to land somewhere regardless.
 *
 * Weight goes to the largest survivor of the same asset class, for the reason
 * `trimToPositions` gives: folding an unfillable bond sleeve into equities would
 * quietly hand someone a more aggressive portfolio than their risk score asked for.
 * Only when no sleeve of that class survives does it cross the divide.
 */
function absorbUnfillable(filled: Target[], unfillable: Target[]): Target[] {
  if (filled.length === 0 || unfillable.length === 0) return round100(filled);

  const out = filled.map((t) => ({ ...t }));
  for (const lost of unfillable) {
    const sameClass = out.filter(
      (t) => BOND_SLEEVES.includes(t.sleeve) === BOND_SLEEVES.includes(lost.sleeve),
    );
    const pool = sameClass.length > 0 ? sameClass : out;
    const host = pool.reduce((best, t) => (t.pct > best.pct ? t : best), pool[0]);
    host.pct += lost.pct;
  }
  return round100(out);
}

/** Rounds to whole percents that still sum to exactly 100. */
function round100(targets: Target[]): Target[] {
  const total = targets.reduce((s, t) => s + t.pct, 0);
  if (total === 0) return targets;
  const scaled = targets.map((t) => ({ ...t, pct: Math.round((t.pct / total) * 100) }));
  const drift = 100 - scaled.reduce((s, t) => s + t.pct, 0);
  if (drift !== 0 && scaled.length > 0) scaled[0].pct += drift;
  return scaled.filter((t) => t.pct > 0).sort((a, b) => b.pct - a.pct);
}

/**
 * Rebalances the targets around what the user already owns.
 *
 * The plan is for their whole portfolio, not just this month's money — so if half
 * their existing holdings are already an S&P 500 fund, the core sleeve is close to
 * full and new money is better spent on the sleeves that are empty. Sleeves already
 * past their share of the combined portfolio are dropped entirely and their weight
 * is redistributed to the ones that are short.
 */
function rebalanceForExisting(
  targets: Target[],
  coverage: Coverage,
  newMoney: number,
): { targets: Target[]; notes: string[] } {
  if (coverage.total <= 0 || newMoney <= 0) return { targets, notes: [] };

  const combined = coverage.total + newMoney;
  const notes: string[] = [];
  const short: Array<{ target: Target; gap: number }> = [];

  for (const t of targets) {
    // What this sleeve should be worth across everything they own.
    const wantDollars = (combined * t.pct) / 100;
    const haveDollars = coverage.bySleeve[t.sleeve] ?? 0;
    const gap = wantDollars - haveDollars;

    if (gap <= 0) {
      notes.push(
        `You already hold enough in ${SLEEVES[t.sleeve].label} — this month's money goes elsewhere.`,
      );
      continue;
    }
    short.push({ target: t, gap });
  }

  if (short.length === 0) {
    // Everything is already covered — keep the original plan rather than returning
    // an empty portfolio, and say why it looks unchanged.
    return {
      targets,
      notes: [
        "Your existing holdings already cover every sleeve this plan calls for, so this is a top-up of the same shape.",
      ],
    };
  }

  // This month's money is split across the sleeves that are short, in proportion to
  // HOW short each one is.
  //
  // Sizing each sleeve independently against the month's money was wrong whenever
  // the existing portfolio was large: every sleeve's shortfall then exceeds a single
  // month's contribution, so every sleeve asked for 100% of it and the plan came out
  // as an even split. A $152,000 holding turned a 54/30/16 plan into 34/33/33 —
  // silently replacing the stock/bond ratio the risk score had chosen with no ratio
  // at all. Relative need is the thing that survives that comparison: with nothing
  // covered the gaps are proportional to the targets and the plan is unchanged, and
  // with one sleeve partly covered only that sleeve gives up ground.
  const totalGap = short.reduce((sum, s) => sum + s.gap, 0);
  const adjusted = short.map(({ target, gap }) => ({
    sleeve: target.sleeve,
    pct: (gap / totalGap) * 100,
    slots: target.slots,
  }));

  for (const { target, gap } of short) {
    // A percentage point of slack, so rounding alone doesn't trip the note.
    if ((gap / totalGap) * 100 < target.pct - 1) {
      notes.push(
        `${SLEEVES[target.sleeve].label} is partly covered by what you already own, so it takes a smaller share.`,
      );
    }
  }

  return { targets: round100(adjusted), notes };
}

// ---------------------------------------------------------------------------
// Selection — rank the whole market inside each sleeve, for THIS user
// ---------------------------------------------------------------------------

/** Averaged dollar volume, falling back to today's if an older cached universe
 *  predates the field — an undefined comparison would silently pass every filter. */
function sustainedVolume(row: MarketRow): number {
  return row.avgDollarVolume ?? row.dollarVolume ?? 0;
}

function eligible(row: MarketRow, spec: SleeveSpec): boolean {
  if (DISQUALIFIED.test(row.name)) return false;
  // Averaged liquidity, not today's — see the individual-stock note below.
  if (sustainedVolume(row) < spec.minDollarVolume) return false;
  if (spec.type === "stock") return row.type === "stock" && investableCompany(row);
  if (spec.type === "bond") return row.type === "bond" && spec.match.test(row.name);
  if (row.type !== "fund") return false;
  if (spec.exclude?.test(row.name)) return false;
  return spec.match.test(row.name);
}

/**
 * Quality gate for the individual-company sleeve.
 *
 * Without this, a pure momentum score reliably surfaces micro-cap biotechs that
 * quadrupled on one trial result: they clear a single-day volume filter on the spike
 * itself and post a spectacular 12-month return. Those are lottery tickets, not
 * long-term holdings, and putting one in a 10-year plan would be indefensible.
 *
 * So a company has to look like a real, established business before it's eligible:
 * sustained (not one-day) liquidity, a share price above penny-stock territory,
 * volatility inside a normal band, and a full year of price history — with returns
 * that are strong but not the kind of vertical move that mean-reverts hard.
 */
function investableCompany(row: MarketRow): boolean {
  if (row.price < 10) return false;
  // Today's volume can't be wildly out of line with its own norm — that's a spike.
  if (row.relVolume > 4) return false;
  // Persistent 6%+ daily swings are a trading vehicle, not a core holding.
  if (row.atrPct > 5.5) return false;
  // Needs a real track record on both horizons.
  if (row.ret12M == null || row.ret3M == null) return false;
  // A 12-month gain over ~250% is a repricing event, not a compounding business.
  if (row.ret12M > 250) return false;
  return true;
}

/**
 * Where a value sits within its own candidate set, 0-1.
 *
 * This is the change that made recommendations differ between users. Scoring on raw
 * values let one factor's natural scale dominate every weighting — liquidity spans
 * six orders of magnitude, trend spans one — so the most-traded fund in each sleeve
 * won regardless of what the weights said. Ranked within the set, every factor
 * contributes on the same 0-1 scale and the user's weights genuinely decide.
 */
function percentiles(values: Array<number | undefined>): number[] {
  const known = values
    .map((v, i) => ({ v: v ?? Number.NEGATIVE_INFINITY, i }))
    .sort((a, b) => a.v - b.v);
  const out = new Array<number>(values.length).fill(0.5);
  if (known.length < 2) return out;
  known.forEach((entry, rank) => {
    out[entry.i] = rank / (known.length - 1);
  });
  return out;
}

interface Ranked {
  row: MarketRow;
  score: number;
  /** The single factor that most pushed this candidate up the list. */
  edge: string;
}

/**
 * Ranks a sleeve's candidates for one particular investor.
 *
 * Every factor is a percentile within the candidate set; the weights come from the
 * user's tilts. Two people looking at the same fifty funds will therefore see
 * different ones at the top — which is the point.
 */
function rankCandidates(
  rows: MarketRow[],
  tilts: Tilts,
  sleeve: SleeveId,
  horizonYears: number,
): Ranked[] {
  if (rows.length === 0) return [];

  const pLiquidity = percentiles(rows.map(sustainedVolume));
  const pLong = percentiles(rows.map((r) => r.ret12M));
  const pMid = percentiles(rows.map((r) => r.ret3M));
  const pNear = percentiles(rows.map((r) => r.ret1M));
  // Inverted: the calmest name in the set scores 1.
  const pCalm = percentiles(rows.map((r) => -r.atrPct));

  const isGrowthName = sleeve === "individualGrowth";
  const isSteadyName = sleeve === "individualSteady";

  // The two stock sleeves are deliberately scored as near-opposites. That is what
  // makes "two aggressive and two calmer" a real instruction rather than a label:
  // the growth sleeve is rewarded for the volatility the steady sleeve is punished
  // for, so they can never converge on the same names.
  let wTrend: number;
  let wCalm: number;
  if (isGrowthName) {
    wTrend = 0.65;
    wCalm = -0.1; // a negative weight actively prefers the livelier names
  } else if (isSteadyName) {
    wTrend = 0.2;
    wCalm = 0.55;
  } else {
    wTrend = 0.15 + tilts.volatility * 0.5;
    wCalm = 0.15 + tilts.caution * 0.5;
  }
  // Liquidity is a qualifier, not the decider — the minimum-volume gate has
  // already thrown out anything genuinely untradeable.
  const wLiquidity = isGrowthName || isSteadyName ? 0.2 : 0.15;

  /**
   * How much each lookback matters, given how long the money is staying invested.
   *
   * A 5-year plan and a 20-year plan should not be handed the same company. The
   * short one has to care what is working now, because there isn't time for a
   * thesis to play out twice; the long one should weight the full-year record and
   * treat one hot quarter as noise.
   */
  const shortHorizon = clamp(1 - (horizonYears - 3) / 12, 0, 1);
  const wRecent = isSteadyName ? shortHorizon * 0.4 : shortHorizon * 0.65;

  return rows
    .map((row, i) => {
      const trend = pLong[i] * (1 - wRecent) + (pMid[i] * 0.6 + pNear[i] * 0.4) * wRecent;
      // Patience flips part of the trend factor: prefer what has lagged, on the
      // grounds that there's time for it to come back. Never applied to the growth
      // sleeve, where the whole idea is to hold what is working.
      const patience = isGrowthName ? 0 : tilts.patience;
      const trendTerm = trend * (1 - patience) + (1 - trend) * patience;

      const score = trendTerm * wTrend + pCalm[i] * wCalm + pLiquidity[i] * wLiquidity;

      const contributions: Array<[string, number]> = [
        ["trend", trendTerm * wTrend],
        ["steadiness", pCalm[i] * Math.max(0, wCalm)],
        ["liquidity", pLiquidity[i] * wLiquidity],
      ];
      contributions.sort((a, b) => b[1] - a[1]);

      return { row, score, edge: contributions[0][0] };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Reorders the top of a ranked list using a per-user seed.
 *
 * Two candidates a hundredth of a point apart are not meaningfully different, and
 * always taking the higher one is why a screen hands every user the same famous
 * ticker. This shuffles only within a band of genuinely comparable scores, so the
 * pick is still one of the best available — just not always the identical one.
 *
 * The seed is the user's whole profile plus the date, so the same person asking
 * the same question today gets the same answer twice (a plan that changed on
 * refresh would be worthless), while a different profile — or the same one next
 * week — draws from the band differently.
 */
function varyTop(ranked: Ranked[], seed: string, band = 0.06): Ranked[] {
  if (ranked.length < 2) return ranked;
  const best = ranked[0].score;
  const contenders = ranked.filter((c) => best - c.score <= band);
  if (contenders.length < 2) return ranked;

  const rand = mulberry32(seedFromString(seed));
  const shuffled = [...contenders];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return [...shuffled, ...ranked.filter((c) => !contenders.includes(c))];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// ---------------------------------------------------------------------------
// Why-blurbs
// ---------------------------------------------------------------------------

const EDGE_PHRASE: Record<string, string> = {
  trend: "it has the strongest record of the funds that fit here",
  steadiness: "it's the steadiest of the candidates that fit here",
  liquidity: "it's the most reliably tradeable of the candidates that fit here",
};

function blurb(sleeve: SleeveId, row: MarketRow, p: InvestorProfile, edge: string): string {
  const ret = row.ret12M;
  const retText = ret != null ? `${ret >= 0 ? "+" : ""}${ret.toFixed(0)}% over the past year` : "";
  const why = EDGE_PHRASE[edge] ?? "it fits this part of your plan best";

  switch (sleeve) {
    case "coreUS":
      return `Owns essentially the whole US market in one holding — the most consistent long-run grower there is, and the reason this is your largest position${retText ? ` (${retText})` : ""}. Chosen over the alternatives because ${why}.`;
    case "international":
      return `Spreads your money outside the US so one country's bad decade doesn't set your whole plan back${retText ? ` (${retText})` : ""}. Picked because ${why}.`;
    case "bondsCore":
      return `Broad investment-grade bonds — the ballast that cushions the drop when stocks fall, and pays interest while it waits. Picked because ${why}.`;
    case "bondsShort":
      return `Short-dated bonds barely move when interest rates do, which is what you want for money you'll need in about ${p.horizonYears} years.`;
    case "dividend":
      return `Established, profitable companies that pay you cash while you hold them — historically a smoother ride than the market overall, which suits ${p.incomeStability === "stable" ? "the steadier half of your plan" : "an income that isn't guaranteed month to month"}.`;
    case "growth":
      return `Tilts toward faster-growing companies for extra upside${retText ? ` (${retText})` : ""} — the trade-off is deeper drops when sentiment turns. Your ${p.horizonYears}-year horizon is what makes that trade worth taking.`;
    case "individualGrowth":
      return `A deliberate growth bet, screened out of the entire US market for momentum over your ${p.horizonYears}-year horizon${retText ? `: ${retText}` : ""}. It moves harder than the funds around it in both directions — that's the trade, and it's why the position is small.`;
    case "individualSteady":
      return `A large, calm company chosen for consistency rather than excitement${retText ? ` (${retText})` : ""} — it's here to hold the individual-stock side of your plan steady while the growth names do the swinging.`;
    case "realEstate":
      return `A small property sleeve that earns rent-driven income and often moves differently from the rest of your portfolio.`;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface LongTermPick {
  ticker: string;
  name: string;
  type: SecurityType;
  sleeve: SleeveId;
  assetClass: string;
  allocationPct: number;
  dollarAmount: number;
  price: number;
  shares: number;
  why: string;
  /** Set for individual companies, so the UI can show the spread of industries. */
  sector?: Sector;
  ret12M?: number;
  ret1M?: number;
  dollarVolume: number;
}

export interface LongTermPlan {
  picks: LongTermPick[];
  screened: number;
  /** How many tickers actually cleared the filters and were ranked. */
  considered: number;
  asOf: string;
  source: "live" | "sample";
  stale: boolean;
  /** Plain-language statements of what about THIS user shaped the plan. */
  personalization: string[];
}

export function buildLongTermPlan(
  universe: Universe | null,
  profile: InvestorProfile,
  sectors: Record<string, Sector> = {},
): LongTermPlan {
  const rows = universe?.rows?.length ? universe.rows : FALLBACK_UNIVERSE;
  const live = Boolean(universe?.rows?.length);
  const tilts = tiltsFor(profile);
  const coverage = coverageOf(profile.existing);
  const shape = portfolioShape(profile.risk, profile.horizonYears, profile.amount);

  // Everything about this person, in one string. Any change to any answer draws a
  // different name out of each band of equally-good candidates.
  const seed = [
    profile.risk,
    profile.horizonYears,
    Math.round(profile.amount),
    profile.incomeStability,
    Math.round(profile.cushionRatio * 10),
    Math.round(profile.highestDebtApr),
    profile.existing.map((e) => e.ticker).sort().join("-"),
    new Date().toISOString().slice(0, 10),
  ].join("|");

  const baseTargets = targetMix(profile, tilts, shape);
  const { targets, notes } = rebalanceForExisting(baseTargets, coverage, profile.amount);

  const used = new Set<string>(coverage.held);
  const usedSectors = new Set<Sector>(
    (Object.keys(coverage.bySector) as Sector[]).filter(
      (s) => s !== "Unknown" && (coverage.bySector[s] ?? 0) > coverage.total * 0.15,
    ),
  );
  const picks: LongTermPick[] = [];
  let considered = 0;

  // Selection runs to completion before any money is assigned. A sleeve that turns
  // out to be unfillable has to hand its share to the sleeves that survived, and
  // that is only knowable once every sleeve has been tried.
  const filled: Array<{ target: Target; chosen: Ranked[] }> = [];
  const unfillable: Target[] = [];

  for (const target of targets) {
    const spec = SLEEVES[target.sleeve];
    const candidates = rows.filter((r) => !used.has(r.ticker) && eligible(r, spec));
    considered += candidates.length;

    const ranked = varyTop(
      rankCandidates(candidates, tilts, target.sleeve, profile.horizonYears),
      `${seed}|${target.sleeve}`,
    );

    const wanted = target.slots;
    const chosen: Ranked[] = [];

    for (const candidate of ranked) {
      if (chosen.length >= wanted) break;
      if (spec.type === "stock") {
        // One company per industry, and none from an industry the user is already
        // concentrated in. Three semiconductor names is one bet, not three.
        const sector = resolveSector(candidate.row.ticker, candidate.row.name, sectors);
        if (sector !== "Unknown" && usedSectors.has(sector)) continue;
        if (sector !== "Unknown") usedSectors.add(sector);
      }
      chosen.push(candidate);
      // Claimed as soon as it is picked rather than when the money is assigned, so
      // a later sleeve can't select the same ticker a second time.
      used.add(candidate.row.ticker);
    }

    if (chosen.length === 0) unfillable.push(target);
    else filled.push({ target, chosen });
  }

  const weights = new Map<SleeveId, number>(
    absorbUnfillable(
      filled.map((f) => f.target),
      unfillable,
    ).map((t) => [t.sleeve, t.pct]),
  );

  for (const { target, chosen } of filled) {
    const spec = SLEEVES[target.sleeve];
    const sleevePct = weights.get(target.sleeve) ?? target.pct;

    chosen.forEach((candidate, i) => {
      const row = candidate.row;
      // Split the sleeve's weight so the parts sum to exactly the sleeve total —
      // the first pick absorbs the remainder rather than each part rounding up.
      const share = Math.floor(sleevePct / chosen.length);
      const pct =
        chosen.length > 1 ? (i === 0 ? sleevePct - share * (chosen.length - 1) : share) : sleevePct;
      const dollarAmount = (profile.amount * pct) / 100;
      const sector =
        spec.type === "stock" ? resolveSector(row.ticker, row.name, sectors) : undefined;
      picks.push({
        ticker: row.ticker,
        name: row.name,
        type: row.type,
        sleeve: target.sleeve,
        assetClass: SLEEVES[target.sleeve].label,
        allocationPct: pct,
        dollarAmount,
        price: row.price,
        shares: row.price > 0 ? dollarAmount / row.price : 0,
        why:
          sector && sector !== "Unknown"
            ? `${blurb(target.sleeve, row, profile, candidate.edge)} Industry: ${sector.toLowerCase()}, kept distinct from your other positions.`
            : blurb(target.sleeve, row, profile, candidate.edge),
        sector,
        ret12M: row.ret12M,
        ret1M: row.ret1M,
        dollarVolume: sustainedVolume(row),
      });
    });
  }

  return {
    // Largest position first, so the list reads in order of where the money goes.
    picks: picks.sort((a, b) => b.allocationPct - a.allocationPct),
    screened: live ? (universe?.screened ?? rows.length) : rows.length,
    considered,
    asOf: universe?.asOf ?? "sample data",
    source: live ? "live" : "sample",
    stale: universe?.stale ?? false,
    personalization: [...explain(profile, tilts), ...notes],
  };
}

/** What about this person, specifically, produced this plan. */
function explain(p: InvestorProfile, tilts: Tilts): string[] {
  const out: string[] = [];

  out.push(
    `Risk ${p.risk}/10 over ${p.horizonYears} years sets the stock-and-bond backbone.`,
  );

  if (p.incomeStability === "unstable") {
    out.push(
      "Because your income varies, we shifted weight toward holdings you could sell on a bad month without locking in a big loss.",
    );
  } else if (p.incomeStability === "somewhat stable") {
    out.push("Your income isn't fully predictable, so the mix is a notch steadier than your risk score alone would give.");
  }

  if (p.highestDebtApr >= 8) {
    out.push(
      `Debt at ${p.highestDebtApr}% APR is its own kind of leverage, so the equity share is pulled back until it's cleared.`,
    );
  }

  if (p.cushionRatio >= 1.5) {
    out.push(
      "Your cash cushion is well beyond the target, which buys room to hold through a drawdown — so the plan leans slightly more into growth.",
    );
  }

  if (tilts.recency > 0.6) {
    out.push(
      "With the money needed relatively soon, selection weights what's working now over what worked a decade ago.",
    );
  } else if (tilts.patience > 0.25) {
    out.push(
      "The long runway lets selection favour solid holdings that have lagged recently, rather than chasing whatever just ran.",
    );
  }

  if (p.existing.length > 0) {
    out.push(
      `We read the ${p.existing.length} holding${p.existing.length === 1 ? "" : "s"} you already own and built around them rather than duplicating them.`,
    );
  }

  return out;
}
