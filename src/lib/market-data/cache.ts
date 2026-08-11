// A small disk-backed cache for expensive market pulls (the full-market grouped
// snapshot, the ETF reference list). With a 5-call/minute budget we cannot refetch
// 12,000 tickers on every page load, and an in-memory cache alone is wiped by every
// dev-server hot reload — so results also land on disk.
import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

const DIR = path.join(os.tmpdir(), "vestly-market-cache");

interface Entry<T> {
  savedAt: number;
  value: T;
}

const memory = new Map<string, Entry<unknown>>();
/** De-dupes concurrent misses so ten simultaneous page loads make one API call. */
const inflight = new Map<string, Promise<unknown>>();

function safeName(key: string): string {
  return key.replace(/[^a-z0-9._-]/gi, "_") + ".json";
}

async function readDisk<T>(key: string): Promise<Entry<T> | null> {
  try {
    const raw = await readFile(path.join(DIR, safeName(key)), "utf8");
    return JSON.parse(raw) as Entry<T>;
  } catch {
    return null;
  }
}

async function writeDisk<T>(key: string, entry: Entry<T>): Promise<void> {
  try {
    await mkdir(DIR, { recursive: true });
    await writeFile(path.join(DIR, safeName(key)), JSON.stringify(entry), "utf8");
  } catch {
    // A cache that can't write is still a working cache.
  }
}

/**
 * Returns the cached value when it's younger than `ttlMs`, otherwise calls `load`.
 *
 * If `load` fails or returns null, a *stale* cached value is served rather than
 * nothing — during a rate-limit cooldown, yesterday's full-market screen is far
 * more useful than an empty page.
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T | null>,
): Promise<{ value: T; stale: boolean; ageMs: number } | null> {
  const now = Date.now();

  let entry = (memory.get(key) as Entry<T> | undefined) ?? null;
  if (!entry) {
    entry = await readDisk<T>(key);
    if (entry) memory.set(key, entry);
  }
  if (entry && now - entry.savedAt < ttlMs) {
    return { value: entry.value, stale: false, ageMs: now - entry.savedAt };
  }

  const pending = inflight.get(key) as Promise<T | null> | undefined;
  const work =
    pending ??
    load()
      .then(async (value) => {
        if (value != null) {
          const fresh: Entry<T> = { savedAt: Date.now(), value };
          memory.set(key, fresh);
          await writeDisk(key, fresh);
        }
        return value;
      })
      .catch(() => null)
      .finally(() => inflight.delete(key));

  if (!pending) inflight.set(key, work as Promise<unknown>);

  const value = await work;
  if (value != null) return { value, stale: false, ageMs: 0 };
  if (entry) return { value: entry.value, stale: true, ageMs: now - entry.savedAt };
  return null;
}

/**
 * Write a value directly, outside the load-on-miss path.
 *
 * For loaders that make partial progress worth keeping: `cached` only stores a
 * value when the loader succeeds outright, which is right for results but wrong
 * for a paginate that got halfway before the rate limiter cut it off.
 */
export async function put<T>(key: string, value: T): Promise<void> {
  const entry: Entry<T> = { savedAt: Date.now(), value };
  memory.set(key, entry);
  await writeDisk(key, entry);
}

/** Forget a key entirely, in memory and on disk. */
export async function drop(key: string): Promise<void> {
  memory.delete(key);
  try {
    await rm(path.join(DIR, safeName(key)));
  } catch {
    // Already gone is the outcome we wanted.
  }
}

/** Read-only peek — used to serve instantly while a refresh runs in the background. */
export async function peek<T>(key: string): Promise<{ value: T; ageMs: number } | null> {
  let entry = (memory.get(key) as Entry<T> | undefined) ?? null;
  if (!entry) {
    entry = await readDisk<T>(key);
    if (entry) memory.set(key, entry);
  }
  return entry ? { value: entry.value, ageMs: Date.now() - entry.savedAt } : null;
}
