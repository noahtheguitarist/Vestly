// Second-by-second live trade ticks.
//
// The grouped-daily provider used for screening has no real-time feed on its free
// tier, so live execution data comes from a dedicated streaming provider. Two are
// supported; whichever key is configured wins:
//
//   Alpaca  — ALPACA_API_KEY + ALPACA_API_SECRET. Free IEX real-time feed.
//   Finnhub — FINNHUB_API_KEY. Free real-time US-stock trade WebSocket.
//
// One process-wide socket is shared by every viewer. Ticks land in a per-symbol
// ring buffer that clients drain by sequence number, so a reconnecting client
// resumes exactly where it left off instead of replaying or skipping trades.
import "server-only";
// Pure arithmetic, no client-only code — the cap has to be the same number on both
// sides of the wire or warmup and live bars would fill gaps to different depths.
import { MAX_FILL_RUN } from "@/lib/trading/live-series";

export type Provider = "alpaca" | "finnhub" | "none";

export interface Tick {
  /** Monotonic sequence number, for gap-free client resume. */
  seq: number;
  /** Exchange timestamp, ms since epoch. */
  t: number;
  price: number;
  size: number;
}

const BUFFER = 900; // ~15 minutes of once-a-second trades per symbol

interface SymbolState {
  ticks: Tick[];
  lastSeq: number;
  subscribers: number;
  lastWanted: number;
}

interface StreamState {
  symbols: Map<string, SymbolState>;
  socket: WebSocket | null;
  connecting: boolean;
  authed: boolean;
  reconnectDelay: number;
  lastError: string | null;
}

/**
 * Held on `globalThis` rather than in module scope.
 *
 * Alpaca's free plan permits exactly ONE concurrent data connection. A dev-server
 * hot reload hands this module a fresh set of module-level bindings while the
 * previous socket is still open, so plain `let`s would open a second connection
 * on every edit and the account would sit at "connection limit exceeded" until
 * the server was fully restarted. A global survives the reload, so the existing
 * socket is found and reused.
 */
const globalStore = globalThis as typeof globalThis & { __vestlyStream?: StreamState };

const state: StreamState = (globalStore.__vestlyStream ??= {
  symbols: new Map<string, SymbolState>(),
  socket: null,
  connecting: false,
  authed: false,
  reconnectDelay: 1_000,
  lastError: null,
});

const symbols = state.symbols;

export function provider(): Provider {
  if (process.env.ALPACA_API_KEY?.trim() && process.env.ALPACA_API_SECRET?.trim()) return "alpaca";
  if (process.env.FINNHUB_API_KEY?.trim()) return "finnhub";
  return "none";
}

function endpoint(): string | null {
  switch (provider()) {
    case "alpaca":
      // IEX is the free real-time feed; "sip" needs a paid subscription.
      return `wss://stream.data.alpaca.markets/v2/${process.env.ALPACA_FEED?.trim() || "iex"}`;
    case "finnhub":
      return `wss://ws.finnhub.io?token=${process.env.FINNHUB_API_KEY!.trim()}`;
    default:
      return null;
  }
}

function stateFor(symbol: string): SymbolState {
  let s = symbols.get(symbol);
  if (!s) {
    s = { ticks: [], lastSeq: 0, subscribers: 0, lastWanted: Date.now() };
    symbols.set(symbol, s);
  }
  return s;
}

function push(symbol: string, t: number, price: number, size: number): void {
  if (!Number.isFinite(price) || price <= 0) return;
  const s = stateFor(symbol);
  s.lastSeq += 1;
  s.ticks.push({ seq: s.lastSeq, t, price, size });
  if (s.ticks.length > BUFFER) s.ticks.splice(0, s.ticks.length - BUFFER);
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

function send(payload: unknown): void {
  if (state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(payload));
  }
}

function subscribeAll(): void {
  const list = [...symbols.keys()];
  if (list.length === 0) return;
  if (provider() === "alpaca") {
    send({ action: "subscribe", trades: list });
  } else {
    for (const s of list) send({ type: "subscribe", symbol: s });
  }
}

function handleMessage(raw: string): void {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }

  if (provider() === "alpaca") {
    // Alpaca sends arrays of messages; T is the message type ("t" = trade).
    const msgs = Array.isArray(data) ? data : [data];
    for (const m of msgs as Array<Record<string, unknown>>) {
      if (m.T === "success" && m.msg === "connected") {
        send({
          action: "auth",
          key: process.env.ALPACA_API_KEY,
          secret: process.env.ALPACA_API_SECRET,
        });
      } else if (m.T === "success" && m.msg === "authenticated") {
        state.authed = true;
        state.lastError = null;
        subscribeAll();
      } else if (m.T === "error") {
        state.lastError = String(m.msg ?? "Alpaca stream error");
      } else if (m.T === "t" && typeof m.S === "string") {
        push(m.S, Date.parse(String(m.t)) || Date.now(), Number(m.p), Number(m.s) || 0);
      }
    }
    return;
  }

  // Finnhub authenticates via the URL token, so the socket is usable immediately.
  const msg = data as { type?: string; data?: Array<Record<string, unknown>> };
  if (msg.type === "trade" && Array.isArray(msg.data)) {
    state.authed = true;
    for (const d of msg.data) {
      if (typeof d.s !== "string") continue;
      push(d.s, Number(d.t) || Date.now(), Number(d.p), Number(d.v) || 0);
    }
  } else if (msg.type === "error") {
    state.lastError = String((data as { msg?: string }).msg ?? "Finnhub stream error");
  }
}

function connect(): void {
  const url = endpoint();
  if (!url || state.socket || state.connecting) return;
  state.connecting = true;

  try {
    const ws = new WebSocket(url);
    state.socket = ws;

    ws.addEventListener("open", () => {
      state.connecting = false;
      state.reconnectDelay = 1_000;
      // Alpaca waits for its own "connected" frame before auth; Finnhub is ready now.
      if (provider() === "finnhub") {
        state.authed = true;
        subscribeAll();
      }
    });

    ws.addEventListener("message", (e: MessageEvent) => {
      handleMessage(typeof e.data === "string" ? e.data : String(e.data));
    });

    ws.addEventListener("error", () => {
      state.lastError = "Stream connection error";
    });

    ws.addEventListener("close", () => {
      state.socket = null;
      state.connecting = false;
      state.authed = false;
      // Reconnect with backoff, but only while something is still being watched.
      if (symbols.size > 0) {
        setTimeout(connect, state.reconnectDelay);
        state.reconnectDelay = Math.min(state.reconnectDelay * 2, 30_000);
      }
    });
  } catch (err) {
    state.connecting = false;
    state.socket = null;
    state.lastError = String(err);
  }
}

/** Start following a symbol. Safe to call repeatedly. */
export function watch(symbol: string): void {
  const s = stateFor(symbol.toUpperCase());
  s.lastWanted = Date.now();
  connect();
  if (state.authed) {
    if (provider() === "alpaca") send({ action: "subscribe", trades: [symbol.toUpperCase()] });
    else send({ type: "subscribe", symbol: symbol.toUpperCase() });
  }
}

/** Drop symbols nothing has asked about for a while, so the subscription list
 *  doesn't grow without bound as the bot rotates between tickers. */
export function pruneIdle(maxIdleMs = 5 * 60_000): void {
  const now = Date.now();
  for (const [sym, s] of symbols) {
    if (now - s.lastWanted <= maxIdleMs) continue;
    if (provider() === "alpaca") send({ action: "unsubscribe", trades: [sym] });
    else send({ type: "unsubscribe", symbol: sym });
    symbols.delete(sym);
  }
}

/** Ticks recorded after `sinceSeq`, plus the latest sequence number. */
export function ticksSince(symbol: string, sinceSeq: number): { ticks: Tick[]; lastSeq: number } {
  const s = symbols.get(symbol.toUpperCase());
  if (!s) return { ticks: [], lastSeq: 0 };
  s.lastWanted = Date.now();
  return { ticks: s.ticks.filter((t) => t.seq > sinceSeq), lastSeq: s.lastSeq };
}

export interface StreamStatus {
  provider: Provider;
  connected: boolean;
  authenticated: boolean;
  error: string | null;
  watching: string[];
}

export function status(): StreamStatus {
  return {
    provider: provider(),
    connected: state.socket?.readyState === WebSocket.OPEN,
    authenticated: state.authed,
    error: state.lastError,
    watching: [...symbols.keys()],
  };
}

// ---------------------------------------------------------------------------
// Candles
// ---------------------------------------------------------------------------

export interface LiveBar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** True for a carried-forward candle covering a bucket that had no prints. */
  filled?: boolean;
}

/** A bucket nothing traded in, carried forward flat from the previous close. */
function flat(t: number, close: number): LiveBar {
  return { t, o: close, h: close, l: close, c: close, v: 0, filled: true };
}

/**
 * Rolls raw trades into fixed-width candles on a CONTINUOUS time axis.
 *
 * Buckets nothing traded in are carried forward flat rather than omitted. That
 * matters more than it sounds: the free IEX feed only sees a few percent of the
 * tape, so a perfectly normal stock goes whole seconds without a print, and a
 * series built only from buckets that had trades is five seconds wide in busy
 * tape and thirty in quiet tape. Every bar-count-based measure in the engine —
 * the VWAP lookback, ATR, the momentum EMAs — then covers an unknown and varying
 * amount of real time, and "one step per candle" stops meaning one step per five
 * seconds. A flat candle is also the honest reading: the price genuinely did not
 * move, because nothing traded.
 */
export function candlesFrom(ticks: Tick[], bucketMs = 1_000): LiveBar[] {
  const bars: LiveBar[] = [];
  for (const tick of ticks) {
    const bucket = Math.floor(tick.t / bucketMs) * bucketMs;
    const last = bars[bars.length - 1];
    if (last && last.t === bucket) {
      last.h = Math.max(last.h, tick.price);
      last.l = Math.min(last.l, tick.price);
      last.c = tick.price;
      last.v += tick.size;
      // A real print lands in a bucket previously carried forward flat only when
      // out-of-order ticks arrive; it's a genuine candle from here on.
      if (last.filled) {
        last.filled = false;
        last.o = tick.price;
      }
      continue;
    }
    if (last) {
      const missing = (bucket - last.t) / bucketMs - 1;
      if (missing > 0 && missing <= MAX_FILL_RUN) {
        for (let k = 1; k <= missing; k++) bars.push(flat(last.t + k * bucketMs, last.c));
      }
    }
    bars.push({ t: bucket, o: tick.price, h: tick.price, l: tick.price, c: tick.price, v: tick.size });
  }
  return bars;
}
