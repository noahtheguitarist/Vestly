import { NextResponse } from "next/server";
import {
  buildLongTermPlan,
  type ExistingPosition,
  type InvestorProfile,
  type LongTermPick,
} from "@/lib/screening/long-term";
import { marketUniverse, warmReference } from "@/lib/market-data/universe";
import { knownSectors, type Sector } from "@/lib/market-data/sectors";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

export type { LongTermPick };

interface RequestBody {
  risk?: number;
  amount?: number;
  horizon?: number;
  incomeStability?: InvestorProfile["incomeStability"];
  cushionRatio?: number;
  highestDebtApr?: number;
  existing?: ExistingPosition[];
}

const STABILITY: InvestorProfile["incomeStability"][] = ["unstable", "somewhat stable", "stable"];

function profileFrom(body: RequestBody): InvestorProfile {
  return {
    risk: clamp(Number(body.risk) || 5, 1, 10),
    amount: Math.max(0, Number(body.amount) || 0),
    horizonYears: Math.max(1, Number(body.horizon) || 10),
    incomeStability: STABILITY.includes(body.incomeStability as InvestorProfile["incomeStability"])
      ? (body.incomeStability as InvestorProfile["incomeStability"])
      : "stable",
    cushionRatio: Math.max(0, Number(body.cushionRatio) || 1),
    highestDebtApr: Math.max(0, Number(body.highestDebtApr) || 0),
    existing: (body.existing ?? [])
      .filter((p) => p && typeof p.ticker === "string" && Number(p.value) > 0)
      .map((p) => ({
        ticker: String(p.ticker).toUpperCase(),
        name: String(p.name ?? p.ticker),
        type: p.type === "bond" || p.type === "fund" ? p.type : "stock",
        value: Number(p.value),
      })),
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

async function plan(profile: InvestorProfile) {
  // Names for the whole market are built in the background on first use.
  warmReference();

  const universe = await marketUniverse();

  // Industry labels for the individual-stock sleeve, read from cache ONLY.
  //
  // Fetching them live was a mistake worth recording: the Polygon free tier allows
  // five calls a minute for the entire app, and warming a dozen sector lookups per
  // recommendation consumed three minutes of that budget each time. Ticker search
  // and per-holding news — both interactive — starved behind it and timed out. The
  // name-based classifier in `sectors.ts` is free, instant, and good enough to keep
  // three semiconductor companies out of the same portfolio, so nothing spends
  // request budget on this any more.
  const stockTickers = (universe?.rows ?? [])
    .filter((r) => r.type === "stock" && (r.avgDollarVolume ?? 0) >= 400_000_000)
    .sort((a, b) => (b.avgDollarVolume ?? 0) - (a.avgDollarVolume ?? 0))
    .slice(0, 80)
    .map((r) => r.ticker);

  const sectors: Record<string, Sector> =
    stockTickers.length > 0 ? await knownSectors(stockTickers) : {};

  return buildLongTermPlan(universe, profile, sectors);
}

/** The full-fidelity path: everything we know about the user travels in the body. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as RequestBody;
  return NextResponse.json(await plan(profileFrom(body)));
}

/** Kept for links and quick checks — risk, amount and horizon only. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return NextResponse.json(
    await plan(
      profileFrom({
        risk: Number(searchParams.get("risk")),
        amount: Number(searchParams.get("amount")),
        horizon: Number(searchParams.get("horizon")),
      }),
    ),
  );
}
