import {
  USER_PROFILE,
  PORTFOLIO_TOTAL_VALUE,
  portfolioHistory,
  changeOverTimeframe,
  historyForTimeframe,
  getSecurity,
  HOLDINGS,
  GOALS,
} from "@/lib/mock-data";
import { renderWeeklyEmail, type WeeklyEmailData } from "@/lib/email-template";

export const runtime = "nodejs";

export async function GET() {
  const conv = (c: { dollarChange: number; pctChange: number }) => ({
    dollar: c.dollarChange,
    pct: c.pctChange,
  });
  const weekSeries = portfolioHistory("1W");
  const week = conv(changeOverTimeframe(weekSeries));
  const month = conv(changeOverTimeframe(portfolioHistory("1M")));
  const allTime = conv(changeOverTimeframe(portfolioHistory("ALL")));

  const firstBench = weekSeries[0]?.benchmarkValue ?? 0;
  const lastBench = weekSeries[weekSeries.length - 1]?.benchmarkValue ?? 0;
  const benchmarkWeekPct = firstBench ? ((lastBench - firstBench) / firstBench) * 100 : 0;

  // Biggest weekly mover among holdings.
  let mover: WeeklyEmailData["mover"];
  let bestAbs = -1;
  for (const h of HOLDINGS) {
    const sec = getSecurity(h.ticker);
    if (!sec) continue;
    const { pctChange } = changeOverTimeframe(historyForTimeframe(sec.history, "1W", h.ticker));
    if (Math.abs(pctChange) > bestAbs) {
      bestAbs = Math.abs(pctChange);
      mover = { ticker: sec.ticker, pct: pctChange, why: h.whyRecommended };
    }
  }

  const g = GOALS[0];
  const goal = g
    ? {
        name: g.name,
        pct: g.targetAmount > 0 ? (g.currentAmount / g.targetAmount) * 100 : 0,
        horizon: g.timeHorizonLabel,
      }
    : undefined;

  const data: WeeklyEmailData = {
    name: USER_PROFILE.name,
    portfolioValue: PORTFOLIO_TOTAL_VALUE,
    week,
    month,
    allTime,
    benchmarkWeekPct,
    mover,
    goal,
  };

  return new Response(renderWeeklyEmail(data), {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
