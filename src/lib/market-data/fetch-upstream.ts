// Every outbound call to a market-data provider goes through here.
//
// A bare `fetch()` has no timeout. On a long-lived dev server a provider that accepts
// the connection and then stalls just looks slow; on serverless it silently consumes
// the entire function budget and the user's request dies with no response at all.
// Nothing here is worth waiting on indefinitely — every caller has a fallback.
import "server-only";

/** Generous enough for a slow provider, far below the functions' own ceiling. */
export const UPSTREAM_TIMEOUT_MS = 8_000;

export async function fetchUpstream(
  url: string,
  init: RequestInit = {},
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<Response | null> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // Timeout, DNS failure, connection reset — all "no data this time".
    return null;
  }
}
