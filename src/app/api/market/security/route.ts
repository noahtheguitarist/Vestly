import { NextResponse } from "next/server";
import { resolveSecurity } from "@/lib/market-data/provider";
import { recentlyRateLimited } from "@/lib/market-data/polygon";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim();
  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker." }, { status: 400 });
  }

  const resolved = await resolveSecurity(ticker);
  if (!resolved) {
    // A throttled lookup is not a missing security. Returning 404 for both is what
    // made a perfectly real ticker render as "page not found" whenever the market
    // data quota was momentarily exhausted.
    if (recentlyRateLimited()) {
      return NextResponse.json(
        {
          error: "Market data is rate-limited right now.",
          retryable: true,
          ticker: ticker.toUpperCase(),
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: `No data for ${ticker.toUpperCase()}.` }, { status: 404 });
  }

  return NextResponse.json(resolved);
}
