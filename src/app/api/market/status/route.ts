import { NextResponse } from "next/server";
import { getDataSource } from "@/lib/market-data/provider";

export const runtime = "nodejs";

export async function GET() {
  const source = getDataSource();
  return NextResponse.json({ source, provider: source === "live" ? "Polygon.io" : "Sample data" });
}
