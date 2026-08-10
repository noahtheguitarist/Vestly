// The signal engine.
//
// This is deliberately ONE strategy with several components rather than a menu the
// user picks from. Choosing between "reversal" and "momentum" is a judgement call
// that requires reading the current regime — which is exactly the job the user is
// delegating to the bot. So every component runs on every bar, each votes with a
// confidence, and a trade is taken only when enough of them agree (a "confluence").
//
// What each component approximates, and how honestly:
//
//   VWAP trend      — real. VWAP is computed from the bars' own price x volume.
//   Mean reversion  — real, single-name. Classical statistical arbitrage trades a
//                     cointegrated PAIR; with one instrument we trade the z-score of
//                     its own deviation from VWAP, which is the same idea applied to
//                     one leg. Labelled as such in the UI.
//   Order flow      — a PROXY. True Level 2 / time-and-sales is not on the current
//                     data plan. Close-location-value weighted by volume is the
//                     standard OHLCV stand-in for buying vs selling pressure.
//   Breakout        — real range breakout, confirmed by a volume surge. A genuine
//                     news-breakout model additionally needs a sentiment feed; the
//                     volume surge is what a news breakout looks like in price data.
//   Momentum        — real. Short/long EMA separation plus rate of change.
//   Volatility gate — real ATR regime filter. Vetoes trades in dead or chaotic tape.

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
  /**
   * True for a bucket nothing traded in, carried forward flat from the previous
   * close so the series stays on a fixed time grid. Indicators read it like any
   * other bar — a bucket with no prints really did have no range and no volume.
   */
  filled?: boolean;
}

export type Signal = "long" | "short" | "hold";

export interface ComponentVote {
  id: string;
  name: string;
  /** -1 (strong short) .. +1 (strong long). */
  vote: number;
  /** 0..1 — how much this component trusts its own read right now. */
  confidence: number;
  /** What it saw, in plain language, with the actual numbers. */
  readout: string;
}

export interface StrategyComponent {
  id: string;
  name: string;
  family: string;
  weight: number;
  description: string;
  /** How faithful the implementation is to the institutional original. */
  fidelity: string;
}

export const COMPONENTS: StrategyComponent[] = [
  {
    id: "vwap",
    name: "VWAP trend continuation",
    family: "Trend",
    weight: 0.24,
    description:
      "Volume-Weighted Average Price is the level institutions benchmark their fills against. Trading above a rising VWAP means buyers are in control and paying up; the component leans with that, and against it when price is below a falling VWAP.",
    fidelity: "Full implementation — VWAP is computed from each bar's price and volume.",
  },
  {
    id: "reversion",
    name: "Statistical mean reversion",
    family: "Stat arb",
    weight: 0.2,
    description:
      "Measures how many standard deviations price has stretched from its own volume-weighted average. Extreme stretches tend to snap back, so this fades over-extended moves — buying capitulation, selling euphoria.",
    fidelity:
      "Single-name form. Classical statistical arbitrage trades a cointegrated pair; with one instrument we trade the z-score of its own deviation.",
  },
  {
    id: "orderflow",
    name: "Order-flow imbalance",
    family: "Microstructure",
    weight: 0.18,
    description:
      "Reads where each bar closes inside its own range, weighted by volume. Bars that close on their highs on heavy volume mean buyers absorbed everything offered — the footprint of real demand rather than drift.",
    fidelity:
      "Proxy. True Level 2 depth and time-and-sales require a real-time market-depth feed; close-location value weighted by volume is the standard OHLCV substitute.",
  },
  {
    id: "breakout",
    name: "Volume-confirmed breakout",
    family: "Catalyst",
    weight: 0.2,
    description:
      "Watches for price clearing its recent range while volume expands. A breakout without volume is noise; a breakout on two or three times normal volume is usually someone large with a reason.",
    fidelity:
      "Full price/volume implementation. A dedicated news-sentiment feed would let it distinguish the catalyst behind the surge.",
  },
  {
    id: "momentum",
    name: "Momentum scalping",
    family: "Momentum",
    weight: 0.18,
    description:
      "Fast and slow exponential averages plus rate of change, for capturing short bursts of directional pressure and standing aside once they stall.",
    fidelity: "Full implementation.",
  },
];

/** Net vote needed before a position is opened. Raising it trades less, but better. */
export const CONFLUENCE_THRESHOLD = 0.22;

// ---------------------------------------------------------------------------
// Indicators
// ---------------------------------------------------------------------------

function ema(values: number[], period: number, end: number): number | null {
  if (end + 1 < period) return null;
  const k = 2 / (period + 1);
  let e = values[end - period + 1];
  for (let i = end - period + 2; i <= end; i++) e = values[i] * k + e * (1 - k);
  return e;
}

/** Session VWAP plus the standard deviation of price around it. */
function vwapStats(
  bars: Bar[],
  end: number,
  lookback = 78,
): { vwap: number; sd: number; slope: number } | null {
  const start = Math.max(0, end - lookback + 1);
  if (end - start < 12) return null;

  let pv = 0;
  let vol = 0;
  for (let i = start; i <= end; i++) {
    const typical = (bars[i].h + bars[i].l + bars[i].c) / 3;
    const v = bars[i].v ?? 1;
    pv += typical * v;
    vol += v;
  }
  if (vol <= 0) return null;
  const vwap = pv / vol;

  let sumSq = 0;
  let n = 0;
  for (let i = start; i <= end; i++) {
    sumSq += (bars[i].c - vwap) ** 2;
    n++;
  }
  const sd = Math.sqrt(sumSq / Math.max(1, n));

  // Slope from the VWAP a third of the window back.
  const midEnd = Math.max(start + 6, end - Math.floor(lookback / 3));
  const prior = midEnd < end ? vwapStats(bars, midEnd, lookback) : null;
  const slope = prior ? (vwap - prior.vwap) / (prior.vwap || 1) : 0;

  return { vwap, sd, slope };
}

/** Average true range over `period` bars, in price terms. */
export function atr(bars: Bar[], end: number, period = 14): number {
  const start = Math.max(1, end - period + 1);
  let sum = 0;
  let n = 0;
  for (let i = start; i <= end; i++) {
    const prevClose = bars[i - 1].c;
    const tr = Math.max(
      bars[i].h - bars[i].l,
      Math.abs(bars[i].h - prevClose),
      Math.abs(bars[i].l - prevClose),
    );
    sum += tr;
    n++;
  }
  return n > 0 ? sum / n : 0;
}

function avgVolume(bars: Bar[], end: number, period = 30): number {
  const start = Math.max(0, end - period + 1);
  let sum = 0;
  let n = 0;
  for (let i = start; i <= end; i++) {
    sum += bars[i].v ?? 0;
    n++;
  }
  return n > 0 ? sum / n : 0;
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

export const WARMUP_BARS = 60;

export function evaluate(bars: Bar[], i: number): ComponentVote[] {
  if (i < WARMUP_BARS) return [];
  const votes: ComponentVote[] = [];
  const price = bars[i].c;
  const stats = vwapStats(bars, i);
  const a = atr(bars, i);

  // --- VWAP trend continuation ---
  if (stats) {
    const distance = (price - stats.vwap) / (stats.sd || 1);
    const trending = Math.sign(stats.slope) === Math.sign(distance) && Math.abs(distance) > 0.35;
    const vote = trending ? Math.sign(distance) * Math.min(1, Math.abs(distance) / 2) : 0;
    votes.push({
      id: "vwap",
      name: "VWAP trend continuation",
      vote,
      confidence: trending ? Math.min(1, Math.abs(stats.slope) * 400 + 0.35) : 0.15,
      readout: `${price >= stats.vwap ? "Above" : "Below"} VWAP (${stats.vwap.toFixed(2)}) by ${Math.abs(distance).toFixed(1)}σ, VWAP ${stats.slope >= 0 ? "rising" : "falling"}`,
    });
  }

  // --- Statistical mean reversion ---
  if (stats && stats.sd > 0) {
    const z = (price - stats.vwap) / stats.sd;
    // Only fires at genuine extremes, and votes AGAINST the stretch.
    const vote = Math.abs(z) > 1.8 ? -Math.sign(z) * Math.min(1, (Math.abs(z) - 1.8) / 1.4) : 0;
    votes.push({
      id: "reversion",
      name: "Statistical mean reversion",
      vote,
      confidence: Math.abs(z) > 1.8 ? Math.min(1, Math.abs(z) / 3.5) : 0.1,
      readout: `${z >= 0 ? "+" : ""}${z.toFixed(1)}σ from VWAP${Math.abs(z) > 1.8 ? " — stretched, fading it" : " — within normal range"}`,
    });
  }

  // --- Order-flow imbalance (close-location value, volume weighted) ---
  {
    const window = 8;
    let pressure = 0;
    let volSum = 0;
    for (let j = Math.max(1, i - window + 1); j <= i; j++) {
      const range = bars[j].h - bars[j].l;
      if (range <= 0) continue;
      // -1 = closed on the low, +1 = closed on the high.
      const clv = ((bars[j].c - bars[j].l) - (bars[j].h - bars[j].c)) / range;
      const v = bars[j].v ?? 1;
      pressure += clv * v;
      volSum += v;
    }
    const imbalance = volSum > 0 ? pressure / volSum : 0;
    const vote = Math.abs(imbalance) > 0.15 ? Math.max(-1, Math.min(1, imbalance * 1.8)) : 0;
    votes.push({
      id: "orderflow",
      name: "Order-flow imbalance",
      vote,
      confidence: Math.min(1, Math.abs(imbalance) * 2.2),
      readout: `${imbalance >= 0 ? "Buyers" : "Sellers"} absorbing ${(Math.abs(imbalance) * 100).toFixed(0)}% of recent range (proxy)`,
    });
  }

  // --- Volume-confirmed breakout ---
  {
    const look = 24;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = Math.max(0, i - look); j < i; j++) {
      hi = Math.max(hi, bars[j].h);
      lo = Math.min(lo, bars[j].l);
    }
    const avgV = avgVolume(bars, i - 1, 30);
    const relV = avgV > 0 ? (bars[i].v ?? 0) / avgV : 1;
    const confirmed = relV > 1.4;
    let vote = 0;
    let note = `No range break (volume ${relV.toFixed(1)}x average)`;
    if (price > hi && confirmed) {
      vote = Math.min(1, (relV - 1.4) / 1.6 + 0.4);
      note = `Broke ${look}-bar high on ${relV.toFixed(1)}x volume`;
    } else if (price < lo && confirmed) {
      vote = -Math.min(1, (relV - 1.4) / 1.6 + 0.4);
      note = `Broke ${look}-bar low on ${relV.toFixed(1)}x volume`;
    } else if (price > hi || price < lo) {
      note = `Range break but volume only ${relV.toFixed(1)}x — unconfirmed, standing aside`;
    }
    votes.push({
      id: "breakout",
      name: "Volume-confirmed breakout",
      vote,
      confidence: confirmed ? Math.min(1, relV / 2.5) : 0.12,
      readout: note,
    });
  }

  // --- Momentum scalping ---
  {
    const closes = bars.slice(0, i + 1).map((b) => b.c);
    const fast = ema(closes, 9, i);
    const slow = ema(closes, 21, i);
    const roc = closes[i - 6] ? (closes[i] - closes[i - 6]) / closes[i - 6] : 0;
    if (fast != null && slow != null) {
      const sep = (fast - slow) / (slow || 1);
      const aligned = Math.sign(sep) === Math.sign(roc) && Math.abs(sep) > 0.0004;
      const vote = aligned ? Math.max(-1, Math.min(1, sep * 320)) : 0;
      votes.push({
        id: "momentum",
        name: "Momentum scalping",
        vote,
        confidence: aligned ? Math.min(1, Math.abs(sep) * 400 + 0.25) : 0.12,
        readout: `Fast EMA ${sep >= 0 ? "above" : "below"} slow by ${(Math.abs(sep) * 100).toFixed(2)}%, ${(roc * 100).toFixed(2)}% over 6 bars`,
      });
    }
  }

  return votes;
}

// ---------------------------------------------------------------------------
// Volatility regime gate
// ---------------------------------------------------------------------------

export interface Regime {
  atr: number;
  atrPct: number;
  state: "dead" | "normal" | "elevated" | "chaotic";
  tradeable: boolean;
  note: string;
}

export function regimeAt(bars: Bar[], i: number): Regime {
  const a = atr(bars, i);
  const atrPct = bars[i].c > 0 ? (a / bars[i].c) * 100 : 0;

  if (atrPct < 0.08) {
    return {
      atr: a,
      atrPct,
      state: "dead",
      tradeable: false,
      note: "Volatility too low — a winning trade wouldn't cover the spread. Standing aside.",
    };
  }
  if (atrPct > 1.6) {
    return {
      atr: a,
      atrPct,
      state: "chaotic",
      tradeable: false,
      note: "Volatility spiking — stops get run on noise alone in this tape. Standing aside.",
    };
  }
  if (atrPct > 0.7) {
    return {
      atr: a,
      atrPct,
      state: "elevated",
      tradeable: true,
      note: "Elevated volatility — position sizes automatically reduced to keep risk constant.",
    };
  }
  return { atr: a, atrPct, state: "normal", tradeable: true, note: "Normal intraday volatility." };
}

// ---------------------------------------------------------------------------
// Confluence
// ---------------------------------------------------------------------------

export interface Decision {
  signal: Signal;
  /** Weighted net vote, -1..1. */
  net: number;
  votes: ComponentVote[];
  regime: Regime;
  /** The components that actually argued for the trade. */
  confluences: string[];
  explanation: string;
}

export function decide(bars: Bar[], i: number): Decision {
  const regime = regimeAt(bars, i);
  const votes = evaluate(bars, i);

  let weighted = 0;
  let weightSum = 0;
  for (const v of votes) {
    const comp = COMPONENTS.find((c) => c.id === v.id);
    if (!comp) continue;
    weighted += v.vote * v.confidence * comp.weight;
    weightSum += comp.weight;
  }
  const net = weightSum > 0 ? weighted / weightSum : 0;

  let signal: Signal = "hold";
  if (regime.tradeable) {
    if (net >= CONFLUENCE_THRESHOLD) signal = "long";
    else if (net <= -CONFLUENCE_THRESHOLD) signal = "short";
  }

  const agreeing = votes
    .filter((v) => (signal === "long" ? v.vote > 0.1 : signal === "short" ? v.vote < -0.1 : false))
    .sort((a, b) => Math.abs(b.vote) - Math.abs(a.vote));

  const explanation =
    signal === "hold"
      ? !regime.tradeable
        ? regime.note
        : `No confluence — net signal ${net.toFixed(2)} is inside the ±${CONFLUENCE_THRESHOLD} band, so the components disagree. Waiting.`
      : `${agreeing.length} of ${votes.length} components agree on a ${signal} (net ${net.toFixed(2)}). ${regime.note}`;

  return {
    signal,
    net,
    votes,
    regime,
    confluences: agreeing.map((v) => `${v.name}: ${v.readout}`),
    explanation,
  };
}

/** One-line status for the header while the bot is flat. */
export function statusLine(decision: Decision): string {
  if (!decision.regime.tradeable) return decision.regime.note;
  const strongest = [...decision.votes].sort((a, b) => Math.abs(b.vote) - Math.abs(a.vote))[0];
  return strongest
    ? `Net ${decision.net >= 0 ? "+" : ""}${decision.net.toFixed(2)} · ${strongest.readout}`
    : "Warming up…";
}
