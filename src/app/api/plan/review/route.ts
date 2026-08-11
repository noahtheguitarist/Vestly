import { NextResponse } from "next/server";
import {
  buildLongTermPlan,
  type ExistingPosition,
  type InvestorProfile,
  type LongTermPick,
} from "@/lib/screening/long-term";
import { marketUniverse } from "@/lib/market-data/universe";
import { knownSectors } from "@/lib/market-data/sectors";
import { assumptionsFor, project, type ConfidenceLevel } from "@/lib/projections";
import type { SecurityType } from "@/lib/types";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

interface Holding {
  ticker: string;
  name?: string;
  type?: SecurityType;
  shares: number;
  costBasis: number;
  lastPrice?: number;
}

interface Body {
  holdings?: Holding[];
  cash?: number;
  risk?: number;
  horizonYears?: number;
  monthlyAmount?: number;
  /** The rest of the financial picture, so the target mix is the same one
   *  onboarding produced rather than a risk-and-horizon approximation of it. */
  incomeStability?: InvestorProfile["incomeStability"];
  cushionRatio?: number;
  highestDebtApr?: number;
  existing?: ExistingPosition[];
  /** Last time the user acted on a review, so we can pace suggestions weekly. */
  lastReviewedAt?: string;
}

export type ActionKind = "buy" | "sell" | "increase" | "reduce" | "hold";

export interface PlanAction {
  kind: ActionKind;
  ticker: string;
  name: string;
  /** Current share of the long-term portfolio, in %. */
  currentPct: number;
  /** Where the fresh screen says it should be. */
  targetPct: number;
  /** Dollars to move. Positive means buy, negative means sell. */
  dollarDelta: number;
  reason: string;
  /** True when this is large enough to be worth acting on now. */
  material: boolean;
}

export interface PlanReview {
  actions: PlanAction[];
  target: LongTermPick[];
  screened: number;
  urgency: "routine" | "attention";
  urgencyReason: string;
  projections: {
    horizon: string;
    years: number;
    current: { central: number; low: number; high: number };
    suggested: { central: number; low: number; high: number };
  }[];
  currentValue: number;
}

const HORIZONS = [
  { horizon: "Next week", years: 1 / 52 },
  { horizon: "Next month", years: 1 / 12 },
  { horizon: "Next year", years: 1 },
  { horizon: "Next 5 years", years: 5 },
];

/** Anything smaller than this is rebalancing noise — not worth a transaction. */
const MATERIAL_PCT = 4;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const holdings = body.holdings ?? [];
  const risk = body.risk ?? 6;
  const horizonYears = body.horizonYears ?? 10;

  const currentValue = holdings.reduce(
    (s, h) => s + (h.lastPrice ?? h.costBasis) * h.shares,
    0,
  );
  // Size the target against what's actually invested, or the monthly contribution
  // when nothing is invested yet.
  const sizingAmount = currentValue > 0 ? currentValue : (body.monthlyAmount ?? 0);

  const universe = await marketUniverse();
  // Two different sets of holdings are in play, and confusing them breaks the
  // review. `existing` is what the user owns OUTSIDE this app — it shapes the
  // target, because a sleeve they already fill elsewhere doesn't need filling
  // again. `holdings` is the in-app portfolio being reviewed, which is compared
  // against that target below. Passing the in-app portfolio as `existing` would
  // have the screener rebalance away from every position it is meant to be
  // grading.
  const profile: InvestorProfile = {
    risk,
    amount: sizingAmount,
    horizonYears,
    incomeStability: body.incomeStability ?? "stable",
    cushionRatio: body.cushionRatio ?? 1,
    highestDebtApr: body.highestDebtApr ?? 0,
    existing: (body.existing ?? []).filter((p) => p && p.ticker && Number(p.value) > 0),
  };
  const cachedSectors = await knownSectors(
    (universe?.rows ?? []).filter((r) => r.type === "stock").slice(0, 60).map((r) => r.ticker),
  );
  const plan = buildLongTermPlan(universe, profile, cachedSectors);

  const currentPctByTicker = new Map<string, number>();
  for (const h of holdings) {
    const value = (h.lastPrice ?? h.costBasis) * h.shares;
    currentPctByTicker.set(h.ticker.toUpperCase(), currentValue > 0 ? (value / currentValue) * 100 : 0);
  }

  const targetByTicker = new Map(plan.picks.map((p) => [p.ticker.toUpperCase(), p]));
  const actions: PlanAction[] = [];

  // Positions the plan wants, that you don't hold enough of.
  for (const pick of plan.picks) {
    const current = currentPctByTicker.get(pick.ticker.toUpperCase()) ?? 0;
    const delta = pick.allocationPct - current;
    const dollarDelta = (delta / 100) * (currentValue || sizingAmount);
    if (current === 0) {
      actions.push({
        kind: "buy",
        ticker: pick.ticker,
        name: pick.name,
        currentPct: 0,
        targetPct: pick.allocationPct,
        dollarDelta,
        reason: pick.why,
        material: pick.allocationPct >= MATERIAL_PCT,
      });
    } else if (Math.abs(delta) >= 1) {
      actions.push({
        kind: delta > 0 ? "increase" : "reduce",
        ticker: pick.ticker,
        name: pick.name,
        currentPct: current,
        targetPct: pick.allocationPct,
        dollarDelta,
        reason:
          delta > 0
            ? `Under target by ${Math.abs(delta).toFixed(0)} points — other holdings have grown around it, so its share of the portfolio has drifted down.`
            : `Over target by ${Math.abs(delta).toFixed(0)} points after recent gains. Trimming back locks in some of that and restores the balance you chose.`,
        material: Math.abs(delta) >= MATERIAL_PCT,
      });
    } else {
      actions.push({
        kind: "hold",
        ticker: pick.ticker,
        name: pick.name,
        currentPct: current,
        targetPct: pick.allocationPct,
        dollarDelta: 0,
        reason: "Within a point of target — leave it alone.",
        material: false,
      });
    }
  }

  // Positions you hold that the plan no longer wants.
  for (const h of holdings) {
    const t = h.ticker.toUpperCase();
    if (targetByTicker.has(t)) continue;
    const current = currentPctByTicker.get(t) ?? 0;
    actions.push({
      kind: "sell",
      ticker: t,
      name: h.name ?? t,
      currentPct: current,
      targetPct: 0,
      dollarDelta: -((current / 100) * currentValue),
      reason:
        "No longer in the screened target mix for your risk level and time horizon — the money is better deployed in the holdings above.",
      material: current >= MATERIAL_PCT,
    });
  }

  actions.sort((a, b) => Math.abs(b.dollarDelta) - Math.abs(a.dollarDelta));

  // "Drift" only means something once there's a portfolio to drift from. An empty
  // account isn't off-target — it just hasn't started.
  const notStarted = holdings.length === 0;
  const drifted = actions.filter((a) => a.material && a.currentPct > 0);
  const biggest = drifted[0];
  const drift = biggest ? Math.abs(biggest.targetPct - biggest.currentPct) : 0;
  const urgency: PlanReview["urgency"] =
    notStarted || drift >= 12 ? "attention" : "routine";

  const urgencyReason = notStarted
    ? plan.picks.length > 0
      ? `You haven't invested yet. Here's the mix we'd start with — ${plan.picks.length} holdings screened for your risk level and ${horizonYears}-year horizon.`
      : "Add a monthly amount in Finances and we'll build your starting mix."
    : drift >= 12
      ? `${biggest.ticker} has drifted ${drift.toFixed(0)} points from its target — enough to shift your actual risk away from the level you chose, so it's worth acting on now rather than waiting for the weekly review.`
      : "Nothing urgent. These are routine adjustments — checking weekly is plenty.";

  return NextResponse.json({
    actions,
    target: plan.picks,
    screened: plan.screened,
    urgency,
    urgencyReason,
    projections: buildProjections(holdings, currentValue, plan.picks, sizingAmount),
    currentValue,
  } satisfies PlanReview);
}

/** Blended expected return and volatility for a set of weighted positions. */
function blend(weights: Array<{ pct: number; type: SecurityType }>) {
  let expected = 0;
  let variance = 0;
  const total = weights.reduce((s, w) => s + w.pct, 0) || 1;
  for (const w of weights) {
    const share = w.pct / total;
    const a = assumptionsFor(w.type);
    expected += a.expectedPct * share;
    // Assumes partial correlation between sleeves — a diversified mix is less
    // volatile than the weighted average of its parts, but not by as much as full
    // independence would imply.
    variance += (a.volatilityPct * share) ** 2 + a.volatilityPct * share * 0.35;
  }
  return { expectedPct: expected, volatilityPct: Math.sqrt(Math.max(1, variance)) };
}

function buildProjections(
  holdings: Holding[],
  currentValue: number,
  picks: LongTermPick[],
  sizingAmount: number,
) {
  const base = currentValue > 0 ? currentValue : sizingAmount;

  const currentWeights = holdings.map((h) => ({
    pct: currentValue > 0 ? (((h.lastPrice ?? h.costBasis) * h.shares) / currentValue) * 100 : 0,
    type: h.type ?? "fund",
  }));
  const suggestedWeights = picks.map((p) => ({ pct: p.allocationPct, type: p.type }));

  const currentBlend = currentWeights.length ? blend(currentWeights) : { expectedPct: 0, volatilityPct: 0 };
  const suggestedBlend = blend(suggestedWeights);

  const confidence: ConfidenceLevel = 90;

  return HORIZONS.map(({ horizon, years }) => {
    const c = project({ ...currentBlend, horizonYears: years, confidence });
    const s = project({ ...suggestedBlend, horizonYears: years, confidence });
    const grow = (pct: number) => base * Math.pow(1 + pct / 100, years);
    return {
      horizon,
      years,
      current: {
        central: currentWeights.length ? grow(c.centralPct) : base,
        low: currentWeights.length ? grow(c.lowPct) : base,
        high: currentWeights.length ? grow(c.highPct) : base,
      },
      suggested: {
        central: grow(s.centralPct),
        low: grow(s.lowPct),
        high: grow(s.highPct),
      },
    };
  });
}
