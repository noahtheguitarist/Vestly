import { NextResponse } from "next/server";
import { buildRecommendation, CANDIDATE_INFO } from "@/lib/recommendations";
import { getDataSource, livePrice } from "@/lib/market-data/provider";

export const runtime = "nodejs";

export interface RecPick {
  ticker: string;
  name: string;
  assetClass: string;
  allocationPct: number;
  price: number;
  live: boolean;
  shares: number;
  dollarAmount: number;
  why: string;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const risk = Number(searchParams.get("risk")) || 5;
  const amount = Math.max(0, Number(searchParams.get("amount")) || 0);

  const targets = buildRecommendation(risk, amount);
  const picks: RecPick[] = [];

  // Sequential to respect Polygon rate limits; falls back to a reference price so a
  // rate-limited or missing quote never drops a holding from the recommendation.
  for (const t of targets) {
    const info = CANDIDATE_INFO[t.ticker] ?? { name: t.ticker, refPrice: 0 };
    let price = info.refPrice;
    let live = false;
    const lp = await livePrice(t.ticker);
    if (lp) {
      price = lp;
      live = true;
    }
    const dollarAmount = (amount * t.allocationPct) / 100;
    picks.push({
      ticker: t.ticker,
      name: info.name,
      assetClass: t.assetClass,
      allocationPct: t.allocationPct,
      price,
      live,
      shares: price > 0 ? dollarAmount / price : 0,
      dollarAmount,
      why: t.why,
    });
  }

  return NextResponse.json({ source: getDataSource(), picks });
}
