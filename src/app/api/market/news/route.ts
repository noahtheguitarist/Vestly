import { NextResponse } from "next/server";
import { getNews } from "@/lib/market-data/provider";
import { blendForTicker, marketNews, OUTLET_NAMES } from "@/lib/market-data/news-feeds";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim();
  const name = (searchParams.get("name") ?? ticker).trim();

  // No ticker means the market-wide feed, used by the dashboard.
  if (!ticker) {
    const rss = await marketNews();
    return NextResponse.json({
      source: rss.length ? "live" : "sample",
      news: blendForTicker([], rss, "", "", 2).items,
      outlets: OUTLET_NAMES,
    });
  }

  const [{ source, news }, rss] = await Promise.all([getNews(ticker), marketNews()]);
  const blended = blendForTicker(news, rss, ticker, name);

  return NextResponse.json({
    source: rss.length || source === "live" ? "live" : "sample",
    news: blended.items,
    context: blended.context,
    outlets: blended.outlets,
  });
}
