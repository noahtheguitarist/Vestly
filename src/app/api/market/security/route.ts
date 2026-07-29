import { NextResponse } from "next/server";
import { resolveSecurity } from "@/lib/market-data/provider";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim();
  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker." }, { status: 400 });
  }

  const resolved = await resolveSecurity(ticker);
  if (!resolved) {
    return NextResponse.json({ error: `No data for ${ticker.toUpperCase()}.` }, { status: 404 });
  }

  return NextResponse.json(resolved);
}
