/**
 * `fetch` that is guaranteed to settle.
 *
 * A plain `fetch()` has no timeout: if the server accepts the connection and then
 * never answers — which is exactly what a starved serverless function does before the
 * platform kills it — the promise stays pending forever and any `finally` that would
 * clear a loading flag never runs. That is how a spinner ends up on screen
 * indefinitely with no error anywhere to explain it.
 *
 * Rejects with an AbortError on timeout, so existing `.catch()` paths handle it.
 */
export function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<Response> {
  // Compose with any caller-supplied signal so component unmounts still cancel.
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (init.signal) signals.push(init.signal);

  return fetch(input, {
    ...init,
    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
  });
}

/** Convenience wrapper: fetch, timeout, parse JSON, or null on any failure. */
export async function fetchJson<T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<T | null> {
  try {
    const res = await fetchWithTimeout(input, init, timeoutMs);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
