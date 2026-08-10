"use client";

// A daily snapshot of the account, and the arithmetic behind "money made".
//
// The number recorded here is the GAIN, not the balance.
//
// It used to be the balance, with a separate running total of deposits subtracted
// at read time: money made = (value now − value then) − (paid in between). That is
// correct arithmetic on top of two counters that have to stay in step forever, and
// they don't. A budget booked twice, a plan that replaced an existing position, a
// month rollover that topped an account back up — any one of them moves a counter
// without moving the balance, and the difference surfaces as a loss the user never
// took. A brand-new account, funded that morning, reported losing $854.
//
// So the gain is computed from the things that are exactly knowable instead — what a
// holding cost against what it's worth, and the realized P&L of trades that actually
// closed — and the snapshot stores that. A period's return is then one subtraction
// between two gains. Deposits do not appear in the arithmetic at all, so no deposit
// can ever masquerade as a gain or a loss, however the money got there.

import { markLocalChange } from "./auth/local-state";

const STORAGE_KEY = "ia-value-history";
const FLOW_KEY = "ia-contributions";
const MAX_POINTS = 800;

export interface ValuePoint {
  /** YYYY-MM-DD */
  d: string;
  /** Total account value that day. */
  v: number;
  /** Cumulative money the user has put in, all-time, as of that day. Retained for
   *  the "paid in" note and for older points; not used to compute returns. */
  f: number;
  /** Money made all-time, across everything, as of that day. */
  g?: number;
  /** The long-term sleeve's share of that gain. */
  lg?: number;
}

export type Period = "1D" | "1W" | "1M" | "1Y" | "ALL";

const PERIOD_DAYS: Record<Exclude<Period, "ALL">, number> = {
  "1D": 1,
  "1W": 7,
  "1M": 30,
  "1Y": 365,
};

export function loadHistory(): ValuePoint[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as ValuePoint[]).map((p) => ({ ...p, f: p.f ?? p.v }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Contributions — money in, as opposed to money made
// ---------------------------------------------------------------------------

/** Total the user has put in, all-time. Shown as context; never used as a return. */
export function loadContributions(): number {
  try {
    return Number(localStorage.getItem(FLOW_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Records money moving in (or out, with a negative amount). */
export function recordContribution(amount: number): number {
  const next = loadContributions() + amount;
  try {
    localStorage.setItem(FLOW_KEY, String(next));
    markLocalChange();
  } catch {
    /* non-critical */
  }
  return next;
}

/** Records today's snapshot, replacing any earlier reading from the same day. */
export function recordValue(total: number, gain: number, longTermGain: number): ValuePoint[] {
  const today = new Date().toISOString().slice(0, 10);
  const history = loadHistory().filter((p) => p.d !== today);
  history.push({
    d: today,
    v: round(total),
    f: loadContributions(),
    g: round(gain),
    lg: round(longTermGain),
  });
  history.sort((a, b) => a.d.localeCompare(b.d));
  const trimmed = history.slice(-MAX_POINTS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    markLocalChange();
  } catch {
    /* non-critical */
  }
  return trimmed;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface PeriodChange {
  dollar: number;
  pct: number;
  /** False when the history doesn't stretch back far enough to measure honestly. */
  available: boolean;
}

const UNAVAILABLE: PeriodChange = { dollar: 0, pct: 0, available: false };

/**
 * Money made over a period: the gain now, less the gain at the start of it.
 *
 * `principal` is what the money made was made ON — the account's value with its
 * gains stripped out — so the percentage answers "how much did what I put in grow
 * by", which is the question the number on the dashboard is read as.
 *
 * Snapshots taken before the gain was recorded carry no `g`, and are skipped rather
 * than guessed at. A user upgrading mid-week loses a few days of comparison and gets
 * "not enough history yet", which is true, instead of a number derived from a
 * baseline that meant something else.
 */
export function gainOver(
  history: ValuePoint[],
  period: Period,
  key: "g" | "lg",
  principal: number,
  /** The gain right now. Deliberately not read out of the last snapshot: that one is
   *  rewritten by an effect, so it trails the live figure by a render and a trade
   *  made seconds ago would show up as no change at all. */
  gainNow: number,
): PeriodChange {
  const pct = (dollar: number) => (principal > 0 ? (dollar / principal) * 100 : 0);

  // All-time needs no baseline: a gain IS the all-time figure, by construction. That
  // makes the first day report exactly $0 rather than "not enough history yet".
  if (period === "ALL") return { dollar: gainNow, pct: pct(gainNow), available: true };

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - PERIOD_DAYS[period]);
  const cutoffKey = cutoff.toISOString().slice(0, 10);

  const baseline = [...history]
    .reverse()
    .find((p) => p.d <= cutoffKey && typeof p[key] === "number");
  if (!baseline) return UNAVAILABLE;

  const dollar = gainNow - (baseline[key] as number);
  return { dollar, pct: pct(dollar), available: true };
}

export const PERIOD_LABELS: Record<Period, string> = {
  "1D": "Today",
  "1W": "This week",
  "1M": "This month",
  "1Y": "This year",
  ALL: "All time",
};
