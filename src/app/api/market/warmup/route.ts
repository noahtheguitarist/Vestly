import { NextResponse } from "next/server";
import { historyAvailable, warmupBars } from "@/lib/market-data/alpaca-history";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * One-second bars leading up to now, so the live series has indicator context the
 * moment it starts instead of waiting an hour for the stream to fill in.
 *
 * Same time unit as `/api/market/ticks` — these two are meant to be concatenated.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim().toUpperCase();
  const minutes = Math.min(240, Math.max(5, Number(searchParams.get("minutes")) || 60));
  // Must match the width `/api/market/ticks` is bucketing at, or warmup and
  // live bars would again be two different units on one axis.
  const bucketMs = Math.max(1_000, Number(searchParams.get("bucket")) || 1_000);

  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker." }, { status: 400 });
  }
  if (!historyAvailable()) {
    return NextResponse.json({ ticker, bars: [], minutes, bucketMs, unavailable: true });
  }

  const bars = await warmupBars(ticker, minutes, bucketMs);

  return NextResponse.json({
    ticker,
    minutes,
    bucketMs,
    bars: bars ?? [],
    unavailable: bars === null,
  });
}
