import { NextResponse } from "next/server";
import { getDataSource } from "@/lib/market-data/provider";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;

export async function GET() {
  const source = getDataSource();
  return NextResponse.json({ source, provider: source === "live" ? "Polygon.io" : "Sample data" });
}
