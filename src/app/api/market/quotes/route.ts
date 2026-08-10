import { NextResponse } from "next/server";
import { quotesFor } from "@/lib/market-data/provider";

export const runtime = "nodejs";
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
