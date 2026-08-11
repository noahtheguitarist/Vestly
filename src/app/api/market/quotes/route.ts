import { NextResponse } from "next/server";
import { quotesFor } from "@/lib/market-data/provider";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * Prices for several tickers at once.
 *
 * Polygon serves a whole list from one snapshot request, so this is a single call
 * against a five-a-minute budget where asking per ticker would be eight. Anything
 * showing a row of prices should come through here.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tickers = (searchParams.get("tickers") ?? "")
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 25);

  if (tickers.length === 0) return NextResponse.json({ quotes: {} });
  return NextResponse.json(await quotesFor(tickers));
}
