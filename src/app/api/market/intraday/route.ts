import { NextResponse } from "next/server";
import { getIntraday } from "@/lib/market-data/provider";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim();
  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker." }, { status: 400 });
  }
  const { source, bars } = await getIntraday(ticker);
  return NextResponse.json({ source, bars });
}
