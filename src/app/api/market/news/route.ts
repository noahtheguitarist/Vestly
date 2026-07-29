import { NextResponse } from "next/server";
import { getNews } from "@/lib/market-data/provider";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim();
  if (!ticker) {
    return NextResponse.json({ error: "Missing ticker." }, { status: 400 });
  }
  const { source, news } = await getNews(ticker);
  return NextResponse.json({ source, news });
}
