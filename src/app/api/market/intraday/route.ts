import { NextResponse } from "next/server";
import { getIntraday } from "@/lib/market-data/provider";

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
  const { source, bars } = await getIntraday(ticker);
  return NextResponse.json({ source, bars });
}
