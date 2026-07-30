import { NextResponse } from "next/server";
import { getIntraday, type Candle } from "@/lib/market-data/provider";

export const runtime = "nodejs";

// Liquid, actively-traded names the auto-trader scans. A full 10,000-ticker live scan isn't
// feasible on standard data plans, so we watch a broad set of the most tradeable stocks.
const UNIVERSE = ["AAPL", "TSLA", "NVDA", "AMD", "MSFT", "AMZN", "META", "GOOGL"];

export async function GET() {
  const results: Array<{ ticker: string; bars: Candle[] }> = [];
  let source: "live" | "sample" = "sample";
  // Sequential to respect rate limits.
  for (const ticker of UNIVERSE) {
    const { source: s, bars } = await getIntraday(ticker);
    if (s === "live") source = "live";
    if (bars.length > 40) results.push({ ticker, bars });
  }
  return NextResponse.json({ source, results });
}
