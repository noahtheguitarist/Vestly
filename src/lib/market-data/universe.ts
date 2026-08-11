// The whole-US-market data layer.
//
// Polygon's grouped-daily endpoint returns every US-listed ticker's OHLCV for a
// given day in a SINGLE request (~12,500 rows), which is what makes a genuine
// full-market screen affordable on a 5-call/minute budget. We pull a handful of
// dated snapshots, join them against a cached ticker reference for names and asset
// types, and hand the result to the screeners.
//
// COLD STARTS ARE THE HARD PART. Assembling that universe takes ~28 rate-limited
// calls — about seven minutes on the free tier. That was survivable on one long-lived
// dev server, which built it once and reused it forever. It is NOT survivable on
// serverless, where every cold instance starts with an empty cache and an empty /tmp,
// and gets killed long before the build finishes. Requests routed to a cold instance
// simply never returned.
//
// So the build never happens inside a request any more. A snapshot is generated at
// build time (scripts/build-market-snapshot.ts) and bundled; a cold instance answers
// from it immediately, and a refresh runs in the background when the budget allows.
// Each grouped day is cached individually, so those background attempts accumulate
// across requests until a full live build succeeds.
import "server-only";
import { cached, drop, peek, put } from "./cache";
import { fetchUpstream } from "./fetch-upstream";
import { noteRateLimited, scheduled, type Priority } from "./rate-limit";
import snapshot from "@/data/market-snapshot.json";
import {
  buildUniverseFrom,
  classify,
  easternYmd,
  recentWeekdays,
  SKIP_TYPES,
  tradableTicker,
  type GroupedBar,
  type GroupedMap,
  type MarketRow,
  type TickerMeta,
  type Universe,
} from "./universe-build";

export { recentWeekdays };
export type { GroupedBar, MarketRow, TickerMeta, Universe };

const BASE = "https://api.polygon.io";

function apiKey(): string | undefined {
  return process.env.POLYGON_API_KEY?.trim() || undefined;
}

export function isLiveEnabled(): boolean {
  return Boolean(apiKey());
}

async function pgRaw<T>(url: string): Promise<T | null> {
  const key = apiKey();
  if (!key) return null;
  const sep = url.includes("?") ? "&" : "?";
  try {
    const res = await fetchUpstream(`${url}${sep}apiKey=${key}`, { cache: "no-store" });
    if (!res) return null;
    if (res.status === 429) {
      noteRateLimited();
      return null;
    }
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Every Polygon call in this module is queued behind the shared rate limiter.
 *
 * Unbounded by default, which is correct ONLY because the callers that leave it
 * unbounded (`groupedForDate`, `tickerReference`) are reached solely from the
 * detached background rebuild. Anything an HTTP request awaits must pass a
 * `timeoutMs` — without one the request hangs until the platform kills it and the
 * browser gets nothing back.
 */
function pg<T>(
  path: string,
  options?: { timeoutMs?: number; priority?: Priority },
): Promise<T | null> {
  return scheduled(() => pgRaw<T>(BASE + path), options);
}

// ---------------------------------------------------------------------------
// Grouped daily bars — the whole market in one request
// ---------------------------------------------------------------------------

interface GroupedResponse {
  status?: string;
  resultsCount?: number;
  results?: Array<{ T: string; o: number; h: number; l: number; c: number; v: number; n?: number; vw?: number }>;
}

const DAY_MS = 86_400_000;

async function groupedForDate(date: string): Promise<GroupedMap | null> {
  const res = await cached<GroupedMap>(`grouped-${date}`, 30 * DAY_MS, async () => {
    const data = await pg<GroupedResponse>(
      `/v2/aggs/grouped/locale/us/market/stocks/${date}?adjusted=true`,
    );
    if (!data?.results?.length) return null;
    const map: GroupedMap = {};
    for (const r of data.results) {
      if (!r.T || !r.c) continue;
      map[r.T] = { o: r.o, h: r.h, l: r.l, c: r.c, v: r.v, n: r.n, vw: r.vw };
    }
    return map;
  });
  return res?.value ?? null;
}

/** The most recent day with actual trading data, plus that day's bars. */
async function latestSession(): Promise<{ date: string; bars: GroupedMap } | null> {
  for (const date of recentWeekdays(5)) {
    const bars = await groupedForDate(date);
    if (bars && Object.keys(bars).length > 1000) return { date, bars };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ticker reference — names and asset types for the whole market
// ---------------------------------------------------------------------------

interface RefResponse {
  results?: Array<{ ticker: string; name?: string; type?: string }>;
  next_url?: string;
}

/** A paginate that ran out of budget, and where the next attempt resumes. */
interface RefProgress {
  map: Record<string, TickerMeta>;
  nextUrl: string;
}

// v2: the v1 key holds truncated references written by the bug described below.
// They are indistinguishable from good ones on inspection, so they are abandoned
// rather than validated.
const REF_KEY = "ticker-reference-v2";
const REF_PROGRESS_KEY = "ticker-reference-progress-v1";
const REF_FIRST_PAGE = "/v3/reference/tickers?market=stocks&active=true&limit=1000";
/** Pages per attempt, not a ceiling on the reference — progress resumes. */
const REF_PAGES_PER_ATTEMPT = 16;

/**
 * Paginates the full ticker reference (~13 requests) and caches it for a week.
 * The first cold call is slow because of the rate limiter, so callers should treat
 * a null result as "names not ready yet" and fall back to the bundled snapshot.
 */
async function tickerReference(): Promise<Record<string, TickerMeta> | null> {
  const res = await cached<Record<string, TickerMeta>>(REF_KEY, 7 * DAY_MS, paginateReference);
  return res?.value ?? null;
}

/**
 * One pass at the reference, resuming wherever the last pass stopped.
 *
 * Returns the map ONLY when pagination ran all the way to the end. This matters far
 * more than it looks: Polygon returns tickers alphabetically, and `buildUniverseFrom`
 * drops every ticker the reference doesn't name. A pass that stopped after five of
 * thirteen pages was still cached for a week as though it were complete, so the
 * screened universe silently ended at "GNR" — 2,375 rows instead of 6,100, with no
 * VOO, SPY, IVV or VTI in it. The `coreUS` sleeve matches names like "S&P 500" and
 * "total stock market", so it had nothing to pick from and the long-term plan came
 * back empty while still reporting that it had screened 12,415 securities.
 *
 * So a short pass now saves its progress and reports failure. Callers fall back to
 * the bundled snapshot, which is complete, and the next background attempt picks up
 * from the page that failed rather than starting over.
 */
async function paginateReference(): Promise<Record<string, TickerMeta> | null> {
  const saved = await peek<RefProgress>(REF_PROGRESS_KEY);
  // Old progress is abandoned rather than resumed: the earlier pages would be a
  // different day's reference, and resuming would stitch two half-markets together.
  const resume = saved && saved.ageMs < DAY_MS ? saved.value : null;

  const out: Record<string, TickerMeta> = resume ? { ...resume.map } : {};
  let url: string | null = resume?.nextUrl ?? REF_FIRST_PAGE;

  for (let page = 0; page < REF_PAGES_PER_ATTEMPT && url; page += 1) {
    const data: RefResponse | null = await pg<RefResponse>(url);
    // A rate limit, a timeout and a genuinely empty page are indistinguishable here,
    // and `next_url` promised there was more — so treat all three as "cut short".
    if (!data?.results?.length) break;
    for (const r of data.results) {
      const type = (r.type ?? "").toUpperCase();
      if (SKIP_TYPES.has(type)) continue;
      const name = r.name ?? r.ticker;
      out[r.ticker] = { name, type: classify(r.type, name), raw: type };
    }
    url = data.next_url ? data.next_url.replace(BASE, "") : null;
  }

  if (url) {
    await put<RefProgress>(REF_PROGRESS_KEY, { map: out, nextUrl: url });
    return null;
  }

  await drop(REF_PROGRESS_KEY);
  return Object.keys(out).length > 500 ? out : null;
}

/** Kick the reference build off without blocking a request on it. */
export function warmReference(): void {
  void tickerReference();
}

// ---------------------------------------------------------------------------
// The screened universe
// ---------------------------------------------------------------------------

const UNIVERSE_KEY = "universe-v2";
const UNIVERSE_TTL_MS = 60 * 60_000;

/**
 * The build-time snapshot. Real Polygon data, just as fresh as the last deploy.
 *
 * Re-screened for tradable share classes on the way out, because the snapshot is
 * bundled at build time and the one in the repo was generated before that filter
 * caught the exchanges' lowercase-suffix form. Applying it here means the fix takes
 * effect on deploy rather than waiting for someone to regenerate the file.
 */
function bundledUniverse(): Universe | null {
  const u = (snapshot as { universe?: Universe }).universe;
  if (!u?.rows?.length) return null;
  const rows = u.rows.filter((r) => tradableTicker(r.ticker));
  return rows.length ? { ...u, rows } : null;
}

async function buildUniverse(): Promise<Universe | null> {
  const latest = await latestSession();
  if (!latest) return null;

  // A handful of recent sessions for relative volume and ATR, plus two long
  // lookbacks for momentum. Missing days degrade gracefully.
  const recentDates = recentWeekdays(6).filter((d) => d !== latest.date).slice(0, 4);
  const recent: GroupedMap[] = [];
  for (const d of recentDates) {
    const bars = await groupedForDate(d);
    if (bars) recent.push(bars);
    if (recent.length >= 3) break;
  }

  const [monthAgo, yearAgo] = await Promise.all([
    groupedForDate(recentWeekdays(1, 30)[0]),
    groupedForDate(recentWeekdays(1, 365)[0]),
  ]);
  const quarterAgo = await groupedForDate(recentWeekdays(1, 91)[0]);

  // Without names there is no universe worth building. Every long-term sleeve is
  // defined by a name pattern ("s&p 500", "aggregate", "dividend"), so a nameless
  // build matches nothing anywhere and yields an empty portfolio; the day-trading
  // scan just shows bare tickers. The bundled snapshot has names, so falling back
  // to it beats screening against a universe that cannot be screened.
  const ref = await tickerReference();
  if (!ref) return null;

  return buildUniverseFrom({ latest, recent, monthAgo, quarterAgo, yearAgo, ref });
}

/** At most one live rebuild in flight per instance. */
let refreshing = false;

function refreshInBackground(): void {
  if (refreshing) return;
  refreshing = true;
  void cached<Universe>(UNIVERSE_KEY, UNIVERSE_TTL_MS, buildUniverse)
    .catch(() => null)
    .finally(() => {
      refreshing = false;
    });
}

/**
 * Whether a live build covers enough of the market to screen against.
 *
 * A live universe is preferred over the bundled snapshot on the assumption that it
 * describes the same market, only fresher. When an upstream failure truncates it —
 * see `paginateReference` — that assumption inverts: the fresher data is a fraction
 * of the market, and preferring it means recommending from a fraction. The snapshot
 * is the yardstick because it is a known-good full build of the same pipeline.
 */
function coversTheMarket(u: Universe | undefined): u is Universe {
  if (!u?.rows?.length || u.namesPending) return false;
  const complete = (snapshot as { universe?: Universe }).universe?.rows?.length ?? 0;
  return u.rows.length >= complete * 0.6;
}

/**
 * The public entry point, and it never blocks on a cold build.
 *
 * Order of preference: a fresh cache, then whatever the cache holds even if stale,
 * then the bundled snapshot. Anything short of fresh — or any live build that turns
 * out not to cover the market — also kicks off a background refresh, so a warm
 * instance converges on live data without any request waiting for it. Returning
 * `stale: true` is how the UI knows to say so.
 */
export async function marketUniverse(): Promise<Universe | null> {
  if (!isLiveEnabled()) {
    const snap = bundledUniverse();
    return snap ? { ...snap, stale: true } : null;
  }

  const hit = await peek<Universe>(UNIVERSE_KEY);
  const live = hit && coversTheMarket(hit.value) ? hit : null;
  if (live && live.ageMs < UNIVERSE_TTL_MS) {
    return { ...live.value, stale: false };
  }

  // A universe we've rejected has to go, not just be ignored: `cached` skips the
  // loader entirely while an entry is inside its TTL, so leaving it there would
  // stall the rebuild for the rest of the hour and serve the snapshot throughout.
  if (hit && !live) await drop(UNIVERSE_KEY);

  refreshInBackground();

  if (live) return { ...live.value, stale: true };
  const snap = bundledUniverse();
  return snap ? { ...snap, stale: true } : null;
}

// ---------------------------------------------------------------------------
// Intraday bars for the finalists
// ---------------------------------------------------------------------------

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/**
 * Minute bars for one ticker over the last few sessions. This is the finest
 * resolution the current Polygon plan exposes; true second-by-second streaming
 * requires a paid real-time plan (the shape of this function doesn't change).
 */
export async function intradayBars(ticker: string, minutes = 5): Promise<Bar[] | null> {
  // `recentWeekdays` starts from yesterday because grouped *daily* bars aren't
  // published until after the close. Intraday aggregates have no such wait, so
  // ending the range yesterday left the replay chart a full session stale.
  const to = easternYmd();
  const from = recentWeekdays(5).slice(-1)[0];
  const key = `intraday-${ticker}-${minutes}-${to}`;
  // Short enough that an open session keeps moving rather than freezing for ten
  // minutes at a time.
  const res = await cached<Bar[]>(key, 2 * 60_000, async () => {
    // A request is waiting on this, so it is interactive AND deadlined. Callers
    // already have a fallback (bars synthesised from the ticker's real daily stats),
    // and showing that beats holding the connection open until the function dies.
    const data = await pg<{
      results?: Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>;
    }>(
      `/v2/aggs/ticker/${ticker.toUpperCase()}/range/${minutes}/minute/${from}/${to}?adjusted=true&sort=asc&limit=50000`,
      { timeoutMs: 5_000, priority: "interactive" },
    );
    if (!data?.results?.length) return null;
    return data.results.map((r) => ({ t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v }));
  });
  return res?.value ?? null;
}
