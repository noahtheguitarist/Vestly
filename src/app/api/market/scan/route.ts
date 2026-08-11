import { NextResponse } from "next/server";
import { marketUniverse, intradayBars, warmReference, type Bar } from "@/lib/market-data/universe";
import { scanMarket, type Candidate } from "@/lib/screening/day-trading";
import { synthIntraday } from "@/lib/screening/synth-intraday";
import { estimatedWaitMs } from "@/lib/market-data/rate-limit";

export const runtime = "nodejs";
// Ceiling for this function. Internal waits are bounded well below it, so a slow
// upstream degrades to cached data instead of the platform killing the request.
export const maxDuration = 30;
export const dynamic = "force-dynamic";

export interface ScanCandidate extends Candidate {
  bars: Bar[];
  /** "live" when these are real minute bars; "simulated" when calibrated from the
   *  ticker's real daily statistics because intraday data wasn't available. */
  barSource: "live" | "simulated";
}

export async function GET() {
  warmReference();

  const universe = await marketUniverse();
  const scan = scanMarket(universe, 5);

  // Real minute bars for the finalists, budget permitting. The rate limiter is
  // shared app-wide, so we only wait for it when a slot is actually free — anything
  // else falls back to a path calibrated from that ticker's real daily numbers.
  const results: ScanCandidate[] = [];
  for (const c of scan.candidates) {
    let bars: Bar[] | null = null;
    if (estimatedWaitMs() < 1_500) {
      bars = await intradayBars(c.ticker, 5);
    }
    const usable = bars && bars.length > 60;
    results.push({
      ...c,
      bars: usable
        ? bars!
        : synthIntraday({
            ticker: c.ticker,
            price: c.price,
            atrPct: c.metrics.atrPct,
            gapPct: c.metrics.gapPct,
            volume: c.metrics.dollarVolume / Math.max(1, c.price),
          }),
      barSource: usable ? "live" : "simulated",
    });
  }

  return NextResponse.json({
    source: scan.source,
    screened: scan.screened,
    asOf: scan.asOf,
    stale: scan.stale,
    candidates: results,
  });
}
