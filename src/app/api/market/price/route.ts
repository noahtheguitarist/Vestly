import { NextResponse } from "next/server";
import { priceFor } from "@/lib/market-data/provider";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * Today's price for one ticker, and nothing else.
 *
 * Deliberately separate from `/api/market/security`, which builds a whole Security
 * — a decade of history, the narrative, the 52-week range — off the market-data
 * plan's five-a-minute budget. Callers that only need a number (the holdings picker
 * asking "how much is one share worth?") were paying that whole cost, and getting a
 * 503 whenever the budget was busy.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim();
  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker." }, { status: 400 });
  }

  const quote = await priceFor(ticker);
  if (!quote) {
    return NextResponse.json(
      { error: `No price for ${ticker.toUpperCase()} right now.`, ticker: ticker.toUpperCase() },
      { status: 404 },
    );
  }

  return NextResponse.json(quote);
}
