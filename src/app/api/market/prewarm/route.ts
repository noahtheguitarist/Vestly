import { NextResponse } from "next/server";
import { estimatedWaitMs } from "@/lib/market-data/rate-limit";
import { isLiveEnabled, marketUniverse, warmReference } from "@/lib/market-data/universe";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * Starts building the whole-market universe WITHOUT waiting for it.
 *
 * A cold build is ~24 Polygon calls, and the free tier allows four a minute, so it
 * can take several minutes. Onboarding used to trigger that build at the moment it
 * needed the answer, leaving the user watching a spinner with no idea anything was
 * happening. Calling this as soon as onboarding opens means the build runs while
 * they're filling in the form, and the recommendation is usually ready by the time
 * they reach it.
 *
 * Returns immediately — the response describes whether a build is in flight, never
 * its result.
 */
export async function GET() {
  if (!isLiveEnabled()) {
    return NextResponse.json({ live: false, warming: false });
  }

  warmReference();
  // Deliberately not awaited: the point is to occupy the rate-limit queue now so the
  // real request later finds a warm cache.
  void marketUniverse();

  return NextResponse.json({
    live: true,
    warming: true,
    estimatedWaitMs: estimatedWaitMs(),
  });
}
