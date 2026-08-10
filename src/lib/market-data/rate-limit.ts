// Polygon's free tier allows ~5 requests per minute across the whole key. Firing
// more produces 429s that silently blank out half the UI, so every Polygon call in
// the app goes through this queue: requests wait their turn instead of failing, and
// a 429 backs the whole queue off rather than hammering the endpoint.
//
// The queue is PRIORITIZED. Two very different kinds of work share one budget:
//
//   interactive — someone is looking at a spinner right now (a quote, a chart, news)
//   bulk        — background screening that nobody is waiting on directly
//
// A single FIFO queue meant a user opening a stock page could sit behind a ~24-call
// whole-market build and wait minutes. Interactive work now jumps ahead of bulk work,
// so the page the user is actually looking at gets the next available token.
import "server-only";

const MAX_PER_WINDOW = Number(process.env.POLYGON_RATE_LIMIT ?? 4);
const WINDOW_MS = 60_000;

export type Priority = "interactive" | "bulk";

interface Task {
  run: () => void;
  priority: Priority;
  /** Insertion order, so equal priorities stay FIFO. */
  seq: number;
}

let timestamps: number[] = [];
/** Set when a 429 comes back; nothing is sent until this passes. */
let cooldownUntil = 0;

const queue: Task[] = [];
let pumping = false;
let seqCounter = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Ms until a token frees up, or 0 if one is available now. */
function waitTime(): number {
  const now = Date.now();
  if (now < cooldownUntil) return cooldownUntil - now;
  timestamps = timestamps.filter((t) => now - t < WINDOW_MS);
  if (timestamps.length < MAX_PER_WINDOW) return 0;
  return WINDOW_MS - (now - timestamps[0]) + 50;
}

function takeNext(): Task | undefined {
  if (queue.length === 0) return undefined;
  let bestIdx = 0;
  for (let i = 1; i < queue.length; i++) {
    const a = queue[i];
    const b = queue[bestIdx];
    const aInteractive = a.priority === "interactive";
    const bInteractive = b.priority === "interactive";
    if (aInteractive !== bInteractive) {
      if (aInteractive) bestIdx = i;
    } else if (a.seq < b.seq) {
      bestIdx = i;
    }
  }
  return queue.splice(bestIdx, 1)[0];
}

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length > 0) {
      const wait = waitTime();
      if (wait > 0) {
        await sleep(wait);
        continue;
      }
      // Re-pick after waiting: a higher-priority task may have arrived meanwhile.
      const task = takeNext();
      if (!task) break;
      timestamps.push(Date.now());
      task.run();
    }
  } finally {
    pumping = false;
    // A task enqueued during the final iteration would otherwise strand the queue.
    if (queue.length > 0) void pump();
  }
}

export function noteRateLimited(retryAfterMs = 20_000): void {
  cooldownUntil = Math.max(cooldownUntil, Date.now() + retryAfterMs);
}

export interface ScheduleOptions {
  timeoutMs?: number;
  priority?: Priority;
}

/**
 * Runs `fn` when a rate-limit token is free. Callers that can't afford to wait
 * should pass a `timeoutMs` and treat `null` as "use the fallback".
 *
 * Accepts a bare number for `timeoutMs` as shorthand.
 */
export function scheduled<T>(
  fn: () => Promise<T>,
  options?: number | ScheduleOptions,
): Promise<T | null> {
  const opts: ScheduleOptions =
    typeof options === "number" ? { timeoutMs: options } : (options ?? {});
  const priority: Priority = opts.priority ?? "bulk";

  const started = new Promise<T | null>((resolve) => {
    queue.push({
      priority,
      seq: seqCounter++,
      run: () => {
        fn().then(
          (v) => resolve(v),
          () => resolve(null),
        );
      },
    });
  });
  void pump();

  if (opts.timeoutMs == null) return started;
  return Promise.race([started, sleep(opts.timeoutMs).then(() => null)]);
}

/** How long a caller would have to wait for the next free slot, in ms. */
export function estimatedWaitMs(): number {
  return waitTime();
}
