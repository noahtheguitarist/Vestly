// Keeping the live series on a fixed time grid.
//
// A candle only exists where a trade happened. That sounds harmless and isn't: the
// free IEX feed sees a few percent of the tape, so even a name as liquid as SPY goes
// whole five-second buckets without a print. Built only from buckets that traded, a
// "five-second" series is five seconds wide in busy tape and thirty in quiet tape —
// which is what made the bot's cadence visibly irregular. Worse, every bar-count
// measure in the engine (the VWAP lookback, ATR, the momentum EMAs) then spans an
// unknown and varying amount of real time, so two stocks with different liquidity
// were never being compared over the same window.
//
// The fix is the one every charting package uses: carry the previous close forward
// through untraded buckets. A flat, zero-volume candle is also the honest reading —
// the price did not move, because nothing traded — and the engine's volatility gate
// already refuses to trade tape that dead.

import type { Bar } from "./strategies";

/** Width of one live candle, and the grid everything below is snapped to. */
export const LIVE_BUCKET_MS = 5_000;

/**
 * How long a bucket is left to settle before it counts as closed.
 *
 * Prints reach us with a little latency, so the instant a bucket's window ends is
 * slightly too early to call it final: a straggler landing a few hundred
 * milliseconds later would change a candle the engine had already decided on.
 */
export const SETTLE_MS = 1_200;

/**
 * Longest run of untraded buckets carried forward before the series is allowed to
 * jump. Ten minutes at a five-second width — enough to bridge a quiet stretch or a
 * trading halt, short enough that an overnight gap can't generate tens of thousands
 * of candles.
 */
export const MAX_FILL_RUN = 120;

/** A bucket nothing traded in, carried forward flat from the previous close. */
export function flatBar(t: number, close: number): Bar {
  return { t, o: close, h: close, l: close, c: close, v: 0, filled: true };
}

/**
 * Appends carried-forward candles to `into` until its last bar is one bucket short
 * of `upTo`. Mutates, and does nothing when the gap is absent or implausibly long.
 */
export function bridgeTo(into: Bar[], upTo: number, bucketMs = LIVE_BUCKET_MS): void {
  const last = into[into.length - 1];
  if (!last) return;
  const missing = Math.round((upTo - last.t) / bucketMs) - 1;
  if (missing <= 0 || missing > MAX_FILL_RUN) return;
  const { t: from, c: close } = last;
  for (let k = 1; k <= missing; k++) into.push(flatBar(from + k * bucketMs, close));
}

/**
 * The newest bucket that can be considered closed, or null when the market is shut.
 *
 * With the market open the clock has to keep running through quiet tape, or the bot
 * would only act when the stock happened to trade. With it shut there is no tape at
 * all, and carrying a flat line forward all night would fabricate an endless series
 * of candles the engine would dutifully re-decide on.
 */
export function settledBucket(marketOpen: boolean, now = Date.now()): number | null {
  if (!marketOpen) return null;
  return Math.floor((now - SETTLE_MS) / LIVE_BUCKET_MS) * LIVE_BUCKET_MS;
}

/** Folds one streamed candle into the bar already holding that bucket. */
function fold(into: Bar, b: Bar): Bar {
  // A bucket carried forward before its prints arrived isn't a candle to merge
  // with — it's a placeholder, and the real candle replaces it outright.
  if (into.filled) return { ...b };
  return {
    ...into,
    h: Math.max(into.h, b.h),
    l: Math.min(into.l, b.l),
    c: b.c,
    v: (into.v ?? 0) + (b.v ?? 0),
  };
}

/**
 * Folds a batch of streamed candles into a ticker's series and advances it to
 * `frontier`, whether or not anything traded.
 *
 * The advance is what makes the cadence a clock rather than a consequence of how
 * often the stock happens to print. Returns a new array; `existing` is untouched.
 */
export function mergeBars(
  existing: Bar[],
  incoming: Bar[],
  frontier: number | null,
  bucketMs = LIVE_BUCKET_MS,
): Bar[] {
  // A shallow copy is enough, and this runs once a second per candidate over a
  // window of ~1,800 bars: every path below REPLACES an element with a fresh
  // object rather than mutating one, so the caller's bars are never touched and
  // cloning them all up front would be pure waste.
  const merged = existing.slice();

  for (const b of incoming) {
    const last = merged[merged.length - 1];

    if (last && b.t < last.t) {
      // A print for a bucket the frontier has already run past. Land it on the bar
      // it belongs to rather than appending it out of order — searching backwards,
      // because a straggler is always within a bucket or two of the end. Not
      // finding it means the bucket has aged out of the window, and the print is
      // simply too late to matter.
      for (let k = merged.length - 1; k >= 0 && merged[k].t >= b.t; k--) {
        if (merged[k].t === b.t) {
          merged[k] = fold(merged[k], b);
          break;
        }
      }
      continue;
    }
    if (last && last.t === b.t) {
      merged[merged.length - 1] = fold(last, b);
      continue;
    }
    if (last) bridgeTo(merged, b.t, bucketMs);
    merged.push({ ...b });
  }

  const newest = merged[merged.length - 1];
  if (newest && frontier != null && frontier > newest.t) {
    bridgeTo(merged, frontier + bucketMs, bucketMs);
  }

  return merged;
}

/**
 * Warmup history followed by streamed prints, as one continuous series.
 *
 * Warmup is fetched once and the socket picks up from wherever it is now, so the
 * two halves rarely meet exactly. The seam is bridged for the same reason every
 * other gap is: one grid, one bar width, end to end.
 */
export function joinWarmup(warm: Bar[], live: Bar[], bucketMs = LIVE_BUCKET_MS): Bar[] {
  if (warm.length === 0) return live;
  // Warmup runs up to "now" and the socket connected slightly before that, so drop
  // any streamed bar the warmup window already covers.
  const cutoff = warm[warm.length - 1].t;
  const tail = live.filter((b) => b.t > cutoff);
  const joined = [...warm];
  if (tail.length > 0) bridgeTo(joined, tail[0].t, bucketMs);
  joined.push(...tail);
  return joined;
}
