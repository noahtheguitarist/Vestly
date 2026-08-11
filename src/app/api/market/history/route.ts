import { NextResponse } from "next/server";
import { pgHistory, recentlyRateLimited } from "@/lib/market-data/polygon";
import { isLiveEnabled } from "@/lib/market-data/universe";
import {
  yahooDailyHistory,
  yahooHistory,
  yahooHistoryWithBenchmark,
} from "@/lib/market-data/yahoo";
import { getSecurity, historyForTimeframe } from "@/lib/mock-data";
import type { Timeframe } from "@/lib/types";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M", "1Y", "5Y", "10Y", "ALL"];

/**
 * A price history for one ticker over one timeframe, normalized to percent change
 * from the first point so two securities at different price levels can be laid over
 * each other honestly.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ticker = (searchParams.get("ticker") ?? "").trim().toUpperCase();
  const tfParam = searchParams.get("tf") as Timeframe | null;
  const timeframe: Timeframe = tfParam && TIMEFRAMES.includes(tfParam) ? tfParam : "1Y";

  if (!ticker) return NextResponse.json({ error: "Missing ticker." }, { status: 400 });

  let points: Array<{ date: string; value: number }> | null = null;
  let source: "live" | "sample" = "sample";

  // Yahoo first for anything a year or longer.
  //
  // It needs no key, is not on the five-a-minute Polygon budget, and reaches back
  // to the listing date rather than the two years Polygon's free tier returns —
  // which is the whole reason a "Max" button can exist at all. Polygon stays the
  // source for intraday and the last month, where its data is the better fit.
  const longRange: Timeframe[] = ["1Y", "5Y", "10Y", "ALL"];
  if (longRange.includes(timeframe)) {
    const yahoo = await yahooHistory(ticker, timeframe);
    if (yahoo && yahoo.points.length > 1) {
      points = yahoo.points;
      source = "live";
    } else {
      // Yahoo's cached ten-year daily series before the market-data plan, because
      // that plan stops two years back — and a "Max" button that quietly shows two
      // years is worse than one that takes a moment longer to find real history.
      const daily = await yahooDailyHistory(ticker, 10);
      if (daily && daily.length > 1) {
        points = daily.map((p) => ({ date: p.date, value: p.value }));
        source = "live";
      }
    }
  }

  if (!points && isLiveEnabled()) {
    const live = await pgHistory(ticker, timeframe);
    if (live && live.length > 1) {
      points = live.map((p) => ({ date: p.date, value: p.value }));
      source = "live";
    }
  }

  // Short ranges Polygon couldn't serve — usually because the budget was spent.
  if (!points && !longRange.includes(timeframe)) {
    const yahoo = await yahooHistory(ticker, timeframe);
    if (yahoo && yahoo.points.length > 1) {
      points = yahoo.points;
      source = "live";
    }
  }

  if (!points) {
    const mock = getSecurity(ticker);
    if (!mock) {
      // Same distinction as /api/market/security: being throttled is temporary and
      // retryable, whereas a 404 tells the UI the ticker will never resolve.
      if (recentlyRateLimited()) {
        return NextResponse.json(
          { error: "Market data is rate-limited right now.", retryable: true, ticker, timeframe },
          { status: 503 },
        );
      }
      return NextResponse.json({ error: `No history for ${ticker}.` }, { status: 404 });
    }
    points = historyForTimeframe(mock.history, timeframe, ticker).map((p) => ({
      date: p.date,
      value: p.value,
    }));
  }

  // The benchmark line, on the security's own dates. Only fetched when asked for,
  // so the common case stays one request.
  let benchmark: Array<{ date: string; value: number; benchmarkValue: number }> | null = null;
  if (searchParams.get("benchmark") === "1" && ticker !== "SPY") {
    const aligned = await yahooHistoryWithBenchmark(ticker, timeframe);
    if (aligned && aligned.length > 1) benchmark = aligned;
  }

  const first = points[0]?.value || 1;
  const benchFirst = benchmark?.[0]?.benchmarkValue || 0;
  const series = points.map((p, i) => ({
    date: p.date,
    value: p.value,
    pct: ((p.value - first) / first) * 100,
    // Rebased to the same starting point, so the two lines are comparable as
    // percentages rather than as share prices that happen to differ by 10x.
    benchmarkValue:
      benchmark && benchFirst > 0 && benchmark[i]
        ? (benchmark[i].benchmarkValue / benchFirst) * first
        : undefined,
  }));

  return NextResponse.json({
    ticker,
    timeframe,
    source,
    series,
    // The true extent of the data, so the UI can say what it actually has rather
    // than implying the full requested range was available.
    firstDate: points[0]?.date ?? null,
    lastDate: points[points.length - 1]?.date ?? null,
    changePct: series[series.length - 1]?.pct ?? 0,
  });
}
