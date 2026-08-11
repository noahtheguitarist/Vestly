import { NextResponse } from "next/server";
import { candlesFrom, pruneIdle, status, ticksSince, watch } from "@/lib/market-data/realtime";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * Live trade ticks for one symbol, resumable by sequence number.
 *
 * The client polls this roughly once a second with the last `seq` it saw, so it
 * receives every trade exactly once even across a reconnect or a tab that was
 * backgrounded — no replayed or skipped prints.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim().toUpperCase();
  const since = Number(searchParams.get("since")) || 0;
  const bucketMs = Math.max(1_000, Number(searchParams.get("bucket")) || 1_000);

  const s = status();
  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker.", status: s }, { status: 400 });
  }
  if (s.provider === "none") {
    return NextResponse.json({
      status: s,
      ticks: [],
      bars: [],
      lastSeq: 0,
      /** Tells the client to fall back to replayed historical bars. */
      unavailable: true,
    });
  }

  watch(ticker);
  pruneIdle();

  const { ticks, lastSeq } = ticksSince(ticker, since);

  return NextResponse.json({
    status: s,
    ticker,
    ticks,
    bars: candlesFrom(ticks, bucketMs),
    lastSeq,
    unavailable: false,
  });
}
