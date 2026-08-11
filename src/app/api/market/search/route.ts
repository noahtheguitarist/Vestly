import { NextResponse } from "next/server";
import { searchSecurities } from "@/lib/market-data/provider";
import type { SecurityType } from "@/lib/types";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;

const VALID_TYPES: SecurityType[] = ["stock", "fund", "bond"];

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? "";
  const typeParam = searchParams.get("type");
  const type = VALID_TYPES.includes(typeParam as SecurityType)
    ? (typeParam as SecurityType)
    : undefined;

  const { source, results } = await searchSecurities(query, type);
  return NextResponse.json({ source, results });
}
