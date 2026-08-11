// Builds the bundled market snapshot that ships with the app.
//
// WHY THIS EXISTS
// A cold serverless instance has an empty cache and an empty /tmp, so it would have
// to make ~28 Polygon calls to build the market universe before it could answer a
// single request. On a 4-per-minute budget that is roughly seven minutes — far longer
// than a serverless function is allowed to live, so those requests never returned at
// all and the UI spun forever. This script does that build ONCE, offline, where it is
// free to take its time, and writes the result into the bundle. Every instance then
// starts warm.
//
// Run it with plain Node (v22.6+ strips the types itself):
//   node --env-file=.env.local scripts/build-market-snapshot.ts
//
// Re-run it whenever you want fresher numbers — the app treats the snapshot as a
// starting point and still refreshes live in the background when the budget allows.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildUniverseFrom,
  classify,
  recentWeekdays,
  SKIP_TYPES,
  type GroupedMap,
  type TickerMeta,
} from "../src/lib/market-data/universe-build.ts";

const BASE = "https://api.polygon.io";
const OUT = path.join(import.meta.dirname, "..", "src", "data", "market-snapshot.json");

const API_KEY = process.env.POLYGON_API_KEY?.trim();
if (!API_KEY) {
  console.error(
    "POLYGON_API_KEY is not set.\n" +
      "Run with:  node --env-file=.env.local scripts/build-market-snapshot.ts",
  );
  process.exit(1);
}

/** Polygon's free tier is ~5 calls/minute. Pace well under it — this runs offline,
 *  so there is no reason to race the limit and get throttled halfway through. */
const GAP_MS = Number(process.env.SNAPSHOT_GAP_MS ?? 13_000);

let calls = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function pg<T>(pathname: string, label: string): Promise<T | null> {
  if (calls > 0) await sleep(GAP_MS);
  calls += 1;
  const sep = pathname.includes("?") ? "&" : "?";
  const url = `${BASE}${pathname}${sep}apiKey=${API_KEY}`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 429) {
        console.warn(`  [${calls}] ${label} — rate limited, backing off 60s`);
        await sleep(60_000);
        continue;
      }
      if (!res.ok) {
        console.warn(`  [${calls}] ${label} — HTTP ${res.status}`);
        return null;
      }
      console.log(`  [${calls}] ${label} — ok`);
      return (await res.json()) as T;
    } catch (err) {
      console.warn(`  [${calls}] ${label} — ${String(err)} (attempt ${attempt}/3)`);
      await sleep(5_000);
    }
  }
  return null;
}

interface GroupedResponse {
  results?: Array<{
    T: string;
    o: number;
    h: number;
    l: number;
    c: number;
    v: number;
    n?: number;
    vw?: number;
  }>;
}

async function grouped(date: string): Promise<GroupedMap | null> {
  const data = await pg<GroupedResponse>(
    `/v2/aggs/grouped/locale/us/market/stocks/${date}?adjusted=true`,
    `grouped ${date}`,
  );
  if (!data?.results?.length) return null;
  const map: GroupedMap = {};
  for (const r of data.results) {
    if (!r.T || !r.c) continue;
    map[r.T] = { o: r.o, h: r.h, l: r.l, c: r.c, v: r.v, n: r.n, vw: r.vw };
  }
  return map;
}

interface RefResponse {
  results?: Array<{ ticker: string; name?: string; type?: string }>;
  next_url?: string;
}

/**
 * The whole ticker reference, or null when the walk didn't reach the end.
 *
 * Completeness is the point, not a nicety. Polygon returns tickers alphabetically
 * and `buildUniverseFrom` drops every ticker the reference doesn't name, so a walk
 * that stops early doesn't produce a slightly smaller universe — it produces one
 * that ends at whatever letter the last successful page reached. The runtime hit
 * exactly that and screened only A-G for a week. Here it would be baked into the
 * bundle, which is the fallback every cold instance answers from, so a short walk
 * has to fail loudly rather than return what it happened to collect.
 */
async function tickerReference(): Promise<Record<string, TickerMeta> | null> {
  const out: Record<string, TickerMeta> = {};
  let url: string | null = "/v3/reference/tickers?market=stocks&active=true&limit=1000";
  let pages = 0;
  // Generous: the walk ends when Polygon stops handing back a cursor, and this is
  // only here so a pagination loop can't run forever.
  while (url && pages < 30) {
    const data: RefResponse | null = await pg<RefResponse>(url, `reference page ${pages + 1}`);
    if (!data?.results?.length) break;
    for (const r of data.results) {
      const type = (r.type ?? "").toUpperCase();
      if (SKIP_TYPES.has(type)) continue;
      const name = r.name ?? r.ticker;
      out[r.ticker] = { name, type: classify(r.type, name), raw: type };
    }
    pages += 1;
    url = data.next_url ? data.next_url.replace(BASE, "") : null;
  }

  if (url) {
    console.error(
      `  reference walk stopped after ${pages} page(s) holding ${Object.keys(out).length} ` +
        `tickers, with more to fetch — treating as failed rather than shipping a partial market`,
    );
    return null;
  }
  return Object.keys(out).length > 500 ? out : null;
}

async function main(): Promise<void> {
  console.log(`Building market snapshot (~${GAP_MS / 1000}s between calls)...\n`);
  const startedAt = Date.now();

  // The most recent session that actually traded.
  let latest: { date: string; bars: GroupedMap } | null = null;
  for (const date of recentWeekdays(5)) {
    const bars = await grouped(date);
    if (bars && Object.keys(bars).length > 1000) {
      latest = { date, bars };
      break;
    }
  }
  if (!latest) {
    console.error("\nCould not fetch a recent trading session. Snapshot not written.");
    process.exit(1);
  }

  // A few prior sessions for relative volume and ATR.
  const recentDates = recentWeekdays(6)
    .filter((d) => d !== latest.date)
    .slice(0, 4);
  const recent: GroupedMap[] = [];
  for (const d of recentDates) {
    const bars = await grouped(d);
    if (bars) recent.push(bars);
    if (recent.length >= 3) break;
  }

  // Long lookbacks for momentum.
  const monthAgo = await grouped(recentWeekdays(1, 30)[0]);
  const quarterAgo = await grouped(recentWeekdays(1, 91)[0]);
  const yearAgo = await grouped(recentWeekdays(1, 365)[0]);

  const ref = await tickerReference();

  const universe = buildUniverseFrom({ latest, recent, monthAgo, quarterAgo, yearAgo, ref });

  // Refuse to replace a good snapshot with a worse one. This file is what every
  // cold instance answers from and what the runtime falls back to when a live build
  // can't be trusted, so it is the one copy of the market that must always be whole.
  if (universe.namesPending) {
    console.error(
      "\nThe ticker reference failed, so every row would be named after its own ticker\n" +
        "and no fund or bond sleeve would match anything. Refusing to write. Try again\n" +
        "in a few minutes — the existing snapshot is untouched.",
    );
    process.exit(1);
  }

  const previous = await readFile(OUT, "utf8").then(
    (raw) => (JSON.parse(raw) as { universe?: { rows?: unknown[] } }).universe?.rows?.length ?? 0,
    () => 0,
  );
  if (previous > 0 && universe.rows.length < previous * 0.6) {
    console.error(
      `\nThis build kept ${universe.rows.length.toLocaleString()} rows against the existing ` +
        `snapshot's ${previous.toLocaleString()}.\nThat is too far short to be a real market. ` +
        "Refusing to write; the existing snapshot is untouched.",
    );
    process.exit(1);
  }

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(
    OUT,
    JSON.stringify({ builtAt: new Date().toISOString(), universe }),
    "utf8",
  );

  const mins = ((Date.now() - startedAt) / 60_000).toFixed(1);
  console.log(
    `\nWrote ${OUT}` +
      `\n  session   ${universe.asOf}` +
      `\n  screened  ${universe.screened.toLocaleString()} tickers` +
      `\n  kept      ${universe.rows.length.toLocaleString()} liquid rows` +
      `\n  names     ${universe.namesPending ? "PENDING (reference failed)" : "resolved"}` +
      `\n  ${calls} API calls in ${mins} min`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
