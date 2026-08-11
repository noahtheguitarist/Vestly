"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Square,
  Play,
  Loader2,
  TriangleAlert,
  ShieldCheck,
  Bot,
  Radar,
  X,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  Info,
  Zap,
  CalendarClock,
  Target,
} from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatCurrency } from "@/lib/format";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { useAnnouncePage } from "@/lib/page-context";
import { Sparkline } from "@/components/charts/Sparkline";
import { TradingChart, toChartPoints } from "@/components/trade/TradingChart";
import {
  COMPONENTS,
  CONFLUENCE_THRESHOLD,
  decide,
  statusLine,
  WARMUP_BARS,
  type Bar,
  type Decision,
} from "@/lib/trading/strategies";
import {
  newAccount,
  stepEngine,
  equity,
  rMultiple,
  type PaperAccount,
  type TradeEvent,
  type TradeRules,
} from "@/lib/trading/engine";
import {
  useDayTradingBook,
  maxPositionValue,
  dailyLossCap,
  realizedToday,
  haltState,
  sizingOptions,
  recommendedMaxPerTrade,
  DAILY_LOSS_CAP_PCT,
} from "@/lib/trading/book";
import {
  LIVE_BUCKET_MS,
  joinWarmup,
  mergeBars,
  settledBucket,
} from "@/lib/trading/live-series";
import { useProfile } from "@/lib/profile-store";
import { splitAllocation } from "@/lib/trading/allocation";
import { useIntake } from "@/lib/intake-store";
import { safeToInvest } from "@/lib/mock-data";
import { marketStatus } from "@/lib/market-hours";

/** How often the live tick feed is drained, and how fast replay mode advances. */
const LIVE_POLL_MS = 1_000;
const REPLAY_MS = 700;
/** Bars between re-checking whether a better candidate has appeared. */
const RESCAN_EVERY = 24;
const CHART_WINDOW = 90;
/** Minutes of history pulled to warm indicators before the stream fills in. */
const WARMUP_MINUTES = 60;
/** Remembers the automate switch between visits. */
const AUTOMATE_KEY = "ia-daytrading-automate";

/** Automation is the default: the whole promise of the feature is that the user
 *  doesn't have to sit and watch it. Off is a deliberate choice they can make. */
function loadAutomate(): boolean {
  try {
    return localStorage.getItem(AUTOMATE_KEY) !== "off";
  } catch {
    return true;
  }
}

function saveAutomate(on: boolean): void {
  try {
    localStorage.setItem(AUTOMATE_KEY, on ? "on" : "off");
  } catch {
    /* non-critical */
  }
}


interface Candidate {
  ticker: string;
  name: string;
  price: number;
  score: number;
  metrics: {
    dollarVolume: number;
    relVolume: number;
    atrPct: number;
    dayRangePct: number;
    gapPct: number;
    spreadBps: number;
  };
  levels: { entry: number; stop: number; target: number; riskPerShare: number; rewardRatio: number };
  reasons: string[];
  bars: Bar[];
  barSource: "live" | "simulated";
}

interface StreamStatus {
  provider: "alpaca" | "finnhub" | "none";
  connected: boolean;
  authenticated: boolean;
  error: string | null;
}

export default function TradePage() {
  useAnnouncePage("Day trading");

  const { profile } = useProfile();
  const { intake } = useIntake();
  const {
    book,
    loaded: bookLoaded,
    setMaxPerTradePct,
    setMonthlyBudget,
    recordClosedTrade,
    resumeToday,
  } = useDayTradingBook();

  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [activeTicker, setActiveTicker] = useState("");
  const [account, setAccount] = useState<PaperAccount | null>(null);
  const [trades, setTrades] = useState<TradeEvent[]>([]);
  const [idx, setIdx] = useState(0);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  /** Set when the screen could not be loaded, so the UI can stop spinning and say why. */
  const [bootError, setBootError] = useState<string | null>(null);
  const [scanMeta, setScanMeta] = useState({ source: "sample", screened: 0 });
  const [decision, setDecision] = useState<Decision | null>(null);
  const [equitySeries, setEquitySeries] = useState<number[]>([]);
  const [whyFor, setWhyFor] = useState<Candidate | null>(null);
  const [stream, setStream] = useState<StreamStatus>({
    provider: "none",
    connected: false,
    authenticated: false,
    error: null,
  });
  /** Bars appended from the live tick feed, keyed by ticker. */
  const [liveTick, setLiveTick] = useState(0);
  /** When on, the bot starts itself and keeps going without being watched. */
  const [automate, setAutomate] = useState(true);
  // Re-evaluated on a timer so the banner clears itself at the opening bell instead
  // of waiting for a reload.
  const [marketClock, setMarketClock] = useState(() => Date.now());
  const market = useMemo(() => marketStatus(new Date(marketClock)), [marketClock]);

  useEffect(() => {
    const id = setInterval(() => setMarketClock(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  /** Read inside the poll loop, which isn't re-created when the session opens. */
  const marketOpenRef = useRef(market.open);
  useEffect(() => {
    marketOpenRef.current = market.open;
  }, [market.open]);

  const equityHistRef = useRef<number[]>([]);
  const candidatesRef = useRef<Candidate[]>([]);
  const liveBarsRef = useRef<Record<string, Bar[]>>({});
  /** History fetched once per ticker, on the same grid as the live bars. */
  const warmupRef = useRef<Record<string, Bar[]>>({});
  const warmupPendingRef = useRef<Set<string>>(new Set());
  const lastSeqRef = useRef<Record<string, number>>({});
  /** Newest candle timestamp already handed to the engine, per ticker. */
  const lastSteppedRef = useRef<Record<string, number>>({});
  const activeRef = useRef("");
  const iRef = useRef(0);
  const acctRef = useRef<PaperAccount | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rulesRef = useRef<TradeRules | null>(null);
  const bootedRef = useRef(false);
  const entryIndexRef = useRef<number | null>(null);
  const liveModeRef = useRef(false);
  const automateRef = useRef(true);

  useEffect(() => {
    const on = loadAutomate();
    setAutomate(on);
    automateRef.current = on;
  }, []);

  const halt = useMemo(() => haltState(book), [book]);
  const recommended = useMemo(() => recommendedMaxPerTrade(profile.riskScore), [profile.riskScore]);

  const rules: TradeRules = useMemo(
    () => ({
      maxPositionValue: maxPositionValue(book),
      // A quarter of the daily cap, so four full-stop losses trip the breaker.
      riskPerTrade: Math.max(1, Math.round(dailyLossCap(book) / 4)),
      atrStopMultiple: 1,
      dailyLossCap: dailyLossCap(book),
    }),
    [book],
  );

  useEffect(() => {
    rulesRef.current = rules;
  }, [rules]);

  function clearTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  /**
   * The series the engine and chart run on.
   *
   * In live mode this is five-second bars end to end — warmup history followed by
   * streamed prints, on one unbroken grid (see `live-series.ts`). Mixing in the
   * scan's five-minute bars would put two time units on one axis and quietly
   * corrupt every bar-count-based indicator (the VWAP lookback, ATR, and therefore
   * the stop distance), so they are never combined. Replay mode is the five-minute
   * path, on its own.
   */
  const seriesFor = useCallback((ticker: string): Bar[] => {
    if (liveModeRef.current) {
      return joinWarmup(warmupRef.current[ticker] ?? [], liveBarsRef.current[ticker] ?? []);
    }
    const c = candidatesRef.current.find((x) => x.ticker === ticker);
    return c?.bars ?? [];
  }, []);

  /** Pulls same-width history for a ticker once, then leaves it alone. */
  const ensureWarmup = useCallback(async (ticker: string): Promise<void> => {
    if (!ticker || warmupRef.current[ticker] || warmupPendingRef.current.has(ticker)) return;
    warmupPendingRef.current.add(ticker);
    try {
      const res = await fetch(
        `/api/market/warmup?ticker=${encodeURIComponent(ticker)}&minutes=${WARMUP_MINUTES}` +
          `&bucket=${LIVE_BUCKET_MS}`,
      );
      const data = await res.json();
      if (!data.unavailable && Array.isArray(data.bars) && data.bars.length > 0) {
        warmupRef.current[ticker] = data.bars as Bar[];
        setLiveTick((n) => n + 1);
      }
    } catch {
      /* the stream still fills in on its own, just without history */
    } finally {
      warmupPendingRef.current.delete(ticker);
    }
  }, []);

  const activeBars = useCallback(() => seriesFor(activeRef.current), [seriesFor]);

  const logSwitch = useCallback((from: string, to: string, reason: string) => {
    setTrades((prev) =>
      [
        {
          id: `${Date.now()}-sw`,
          time: Date.now(),
          side: "switch" as const,
          shares: 0,
          price: 0,
          ticker: to,
          reason: from ? `Moved off ${from} — ${reason}` : `Now trading ${to} — ${reason}`,
        },
        ...prev,
      ].slice(0, 80),
    );
  }, []);

  const maybeSwitch = useCallback(
    (i: number) => {
      const acct = acctRef.current;
      if (!acct || acct.position) return; // never switch mid-trade
      const list = candidatesRef.current;
      if (list.length < 2) return;

      const currentSeries = activeBars();
      let best = activeRef.current;
      let bestNet =
        currentSeries.length > WARMUP_BARS
          ? Math.abs(decide(currentSeries, Math.min(i, currentSeries.length - 1)).net)
          : 0;

      for (const c of list) {
        if (c.ticker === activeRef.current) continue;
        const s = seriesFor(c.ticker);
        const j = Math.min(i, s.length - 1);
        if (j < WARMUP_BARS) continue;
        const net = Math.abs(decide(s, j).net);
        if (net > bestNet * 1.3 && net > CONFLUENCE_THRESHOLD) {
          best = c.ticker;
          bestNet = net;
        }
      }
      if (best !== activeRef.current) {
        const from = activeRef.current;
        activeRef.current = best;
        setActiveTicker(best);
        logSwitch(from, best, `${best} has a clearer setup right now`);
      }
    },
    [activeBars, seriesFor, logSwitch],
  );

  /** Runs the engine for the bar at index `i` of the active series. */
  const step = useCallback(
    (bars: Bar[], i: number) => {
      if (i < WARMUP_BARS || i >= bars.length) return;
      const price = bars[i].c;
      const d = decide(bars, i);
      setDecision(d);

      const acct = acctRef.current;
      const r = rulesRef.current;
      if (!acct || !r) return;

      const { account: next, trade } = stepEngine(acct, price, d, r);
      if (trade && (trade.side === "buy" || trade.side === "short")) {
        entryIndexRef.current = i;
        if (next.position) next.position.entryIndex = i;
      }
      if (trade?.pnl != null) {
        entryIndexRef.current = null;
        recordClosedTrade(trade.pnl);
      }

      acctRef.current = next;
      setAccount(next);
      setIdx(i);

      equityHistRef.current.push(equity(next, price));
      if (equityHistRef.current.length > 240) equityHistRef.current.shift();
      setEquitySeries([...equityHistRef.current]);

      if (trade) {
        trade.barIndex = i;
        trade.ticker = activeRef.current;
        setTrades((t) => [trade, ...t].slice(0, 80));
      }
      if (next.halted) {
        clearTimer();
        setRunning(false);
      }
    },
    [recordClosedTrade],
  );

  /** Folds a batch of streamed candles into a ticker's live series, and advances
   *  that series to `frontier` whether or not anything traded. */
  const mergeLiveBars = useCallback(
    (ticker: string, incoming: Bar[], frontier: number | null) => {
      const merged = mergeBars(liveBarsRef.current[ticker] ?? [], incoming, frontier);
      liveBarsRef.current[ticker] = merged.slice(-1_800);
    },
    [],
  );

  // --- Live mode: drain the tick feed and step once per new second -----------
  const pollTicks = useCallback(async () => {
    const list = candidatesRef.current;
    if (list.length === 0) return;
    try {
      // Every candidate is drained, not just the active one: `maybeSwitch`
      // compares their series against each other, and a comparison between a
      // current series and stale ones picks the wrong stock.
      const results = await Promise.all(
        list.map(async (c) => {
          const since = lastSeqRef.current[c.ticker] ?? 0;
          const res = await fetch(
            `/api/market/ticks?ticker=${encodeURIComponent(c.ticker)}&since=${since}` +
              `&bucket=${LIVE_BUCKET_MS}`,
          );
          return { ticker: c.ticker, since, data: await res.json() };
        }),
      );

      const active = activeRef.current;
      const activeResult = results.find((r) => r.ticker === active) ?? results[0];
      if (activeResult) setStream(activeResult.data.status);
      if (activeResult?.data.unavailable) {
        liveModeRef.current = false;
        return;
      }

      // One frontier for every candidate, read once: the whole point is that they
      // all sit on the same five-second grid, so `maybeSwitch` compares indicators
      // measured over the same stretch of real time.
      const frontier = settledBucket(marketOpenRef.current);
      for (const { ticker, since, data } of results) {
        lastSeqRef.current[ticker] = data.lastSeq ?? since;
        mergeLiveBars(ticker, data.bars ?? [], frontier);
      }
      setLiveTick((n) => n + 1);

      const before = seriesFor(active);
      if (before.length === 0) return;
      if ((before.length - 1) % RESCAN_EVERY === 0) maybeSwitch(before.length - 1);

      // `maybeSwitch` may have just moved us to a different ticker, so resolve
      // the series again. Stepping the pre-switch series here is what made the
      // readouts describe the stock we had already left.
      const nowActive = activeRef.current;
      void ensureWarmup(nowActive);
      const series = nowActive === active ? before : seriesFor(nowActive);
      if (series.length < 2) return;

      // The feed is drained every second but a candle is five seconds wide, so
      // the newest candle is still forming on most polls. Evaluate a candle only
      // once, when the next one opens and it can no longer change — otherwise the
      // engine would re-decide five times on partial data and the equity curve
      // would gain five points per candle.
      //
      // With the series now carried forward through untraded buckets, the newest
      // timestamp advances on the clock rather than on the tape, so this fires
      // exactly once every five seconds while the market is open.
      const newest = series[series.length - 1].t;
      if (lastSteppedRef.current[nowActive] === newest) return;
      lastSteppedRef.current[nowActive] = newest;
      step(series, series.length - 2);
    } catch {
      /* transient — next poll retries */
    }
  }, [seriesFor, maybeSwitch, step, mergeLiveBars, ensureWarmup]);

  // --- Replay mode: advance through historical bars --------------------------
  const replayTick = useCallback(() => {
    const bars = activeBars();
    if (bars.length === 0) return;
    if (iRef.current >= bars.length - 1) iRef.current = WARMUP_BARS;
    iRef.current += 1;
    const i = iRef.current;
    if (i % RESCAN_EVERY === 0) maybeSwitch(i);
    step(activeBars(), i);
  }, [activeBars, maybeSwitch, step]);

  const tickRef = useRef<() => void>(() => {});
  useEffect(() => {
    tickRef.current = () => {
      if (liveModeRef.current) void pollTicks();
      else replayTick();
    };
  }, [pollTicks, replayTick]);

  const startEngine = useCallback(() => {
    clearTimer();
    timerRef.current = setInterval(
      () => tickRef.current(),
      liveModeRef.current ? LIVE_POLL_MS : REPLAY_MS,
    );
    setRunning(true);
  }, []);

  const stopEngine = useCallback(() => {
    clearTimer();
    setRunning(false);
  }, []);

  /**
   * Scans the market and prepares the account, WITHOUT trading.
   *
   * Kept separate from starting the engine so the page always has candidates and a
   * plan to show — including while the market is shut, when there is analysis to
   * display but nothing to trade.
   */
  const boot = useCallback(async (thenStart: boolean) => {
    setLoading(true);
    try {
      // Both calls are hard-bounded. Without a timeout a starved instance can hold
      // the connection open until the platform kills it, and this promise never
      // settles — which left `loading` true and the screen spinning forever.
      const [scanRes, tickRes] = await Promise.all([
        fetchWithTimeout("/api/market/scan", {}, 25_000).then((r) => r.json()),
        fetchWithTimeout("/api/market/ticks?ticker=SPY", {}, 10_000)
          .then((r) => r.json())
          .catch(() => null),
      ]);

      const list: Candidate[] = scanRes.candidates ?? [];
      if (list.length === 0) {
        setBootError("The market screen came back empty. Try again in a moment.");
        return;
      }
      setBootError(null);

      candidatesRef.current = list;
      setCandidates(list);
      setScanMeta({ source: scanRes.source, screened: scanRes.screened });

      if (tickRes?.status) setStream(tickRes.status);
      liveModeRef.current = Boolean(tickRes && !tickRes.unavailable);

      // Warm every candidate before the first step, so the engine has a full
      // indicator window immediately and switch comparisons are like-for-like.
      if (liveModeRef.current) {
        await Promise.all(list.map((c) => ensureWarmup(c.ticker)));
      }

      const first = list[0];
      activeRef.current = first.ticker;
      setActiveTicker(first.ticker);
      iRef.current = liveModeRef.current
        ? Math.max(0, seriesFor(first.ticker).length - 1)
        : Math.max(WARMUP_BARS, first.bars.length - CHART_WINDOW);

      const starting = book.equity > 0 ? book.equity : book.monthlyBudget;
      acctRef.current = newAccount(starting);
      setAccount(acctRef.current);
      setIdx(iRef.current);
      equityHistRef.current = [starting];
      setEquitySeries([starting]);
      logSwitch(
        "",
        first.ticker,
        `top of ${(scanRes.screened ?? 0).toLocaleString()} screened tickers`,
      );
      if (thenStart) startEngine();
    } catch {
      // Leave the engine stopped, but say so — a silent failure here used to be
      // indistinguishable from "still loading".
      setBootError("Couldn't reach the market screen. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  }, [book.equity, book.monthlyBudget, logSwitch, startEngine, ensureWarmup, seriesFor]);

  /** The Start button, and what Automate calls on the user's behalf. */
  const start = useCallback(() => {
    if (acctRef.current) startEngine();
    else void boot(true);
  }, [boot, startEngine]);

  /** The Stop button. Stopping by hand also switches automation off — otherwise
   *  the bot would restart itself moments later and the button would look broken. */
  const stop = useCallback(() => {
    stopEngine();
    setAutomate(false);
    automateRef.current = false;
    saveAutomate(false);
  }, [stopEngine]);

  const toggleAutomate = useCallback(() => {
    const next = !automateRef.current;
    setAutomate(next);
    automateRef.current = next;
    saveAutomate(next);
    if (next) start();
  }, [start]);

  // Always scan on arrival so there's something to show; only trade if automation
  // is on. A scan with the market shut is the whole point of the next-session plan.
  useEffect(() => {
    if (!bookLoaded || bootedRef.current) return;
    if (book.monthlyBudget <= 0) {
      setLoading(false);
      return;
    }
    bootedRef.current = true;
    void boot(automateRef.current);
    return () => clearTimer();
  }, [bookLoaded, book.monthlyBudget, boot]);

  // With automation on, the bot picks itself back up at the opening bell rather
  // than waiting for the user to come back and press something.
  useEffect(() => {
    if (!automate || running || loading || !account) return;
    if (!market.open || halt.halted) return;
    startEngine();
  }, [automate, running, loading, account, market.open, halt.halted, startEngine]);

  useEffect(() => () => clearTimer(), []);

  const bars = useMemo(
    () => seriesFor(activeTicker),
    // liveTick forces a recompute as new candles arrive.
    [seriesFor, activeTicker, liveTick],
  );
  const activeCandidate = candidates.find((c) => c.ticker === activeTicker) ?? null;
  // The engine steps on the last *completed* candle, so `idx` trails the tape by
  // one bucket. Marking the account to that stale close would misprice an open
  // position by up to five seconds, so display and P&L use the newest print —
  // but only in live mode, where bars past `idx` exist. In replay they are the
  // future and must stay hidden.
  const price = stream.authenticated
    ? (bars[bars.length - 1]?.c ?? 0)
    : bars.length && bars[idx]
      ? bars[idx].c
      : (bars[bars.length - 1]?.c ?? 0);
  const eq = account ? equity(account, price) : book.equity;
  const eqChange = account ? eq - account.startingCash : 0;
  const eqChangePct =
    account && account.startingCash > 0 ? (eqChange / account.startingCash) * 100 : 0;
  const position = account?.position ?? null;
  const openR = position ? rMultiple(position, price) : 0;
  const buyingPower = account
    ? Math.max(0, account.startingCash + account.realizedPnl)
    : book.equity;

  const chartPoints = useMemo(
    () => toChartPoints(bars, Math.max(0, idx - CHART_WINDOW), idx),
    [bars, idx],
  );

  const effectiveRisk = useMemo(() => {
    const atrPct = activeCandidate?.metrics.atrPct;
    if (!atrPct) return rules.riskPerTrade;
    return Math.min(rules.riskPerTrade, (rules.maxPositionValue * atrPct) / 100);
  }, [activeCandidate, rules]);

  const suggestedBudget = useMemo(() => {
    const { amount } = safeToInvest(intake);
    return splitAllocation(amount, profile.riskScore).dayTrading;
  }, [intake, profile.riskScore]);

  if (bookLoaded && book.monthlyBudget <= 0) {
    return (
      <NoBudget
        suggested={suggestedBudget}
        onSet={(v) => {
          setMonthlyBudget(v);
          bootedRef.current = false;
        }}
      />
    );
  }

  const live = liveModeRef.current && stream.authenticated;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* ---------- Top section ---------- */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-text-primary">
            <Bot size={22} className="text-brand" /> Automated day trading
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Vestly screens the whole US market, picks what to trade, sizes the position to the
            stock&apos;s own volatility, and trades it — <span className="text-status-good">long</span>{" "}
            or <span className="text-status-critical">short</span>. Paper money only, no real orders.
            Day trading is high-risk and most active traders underperform a simple index fund.
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
            scanMeta.source === "live"
              ? "border-status-good/30 bg-status-good/10 text-status-good"
              : "border-border-strong bg-surface text-text-muted"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${scanMeta.source === "live" ? "bg-status-good" : "bg-text-muted"}`}
          />
          {scanMeta.source === "live"
            ? `${scanMeta.screened.toLocaleString()} tickers screened`
            : "Sample data"}
        </span>
      </div>

      {/* With the market shut there is nothing to trade but plenty to show: the
          screen has already run, and this is what it concluded. */}
      {!market.open && (
        <NextSessionPlan
          candidates={candidates}
          loading={loading}
          error={bootError}
          onRetry={() => void boot(false)}
          market={market}
          book={book}
          automate={automate}
          onSelect={setWhyFor}
        />
      )}

      <CandidateStrip
        candidates={candidates}
        active={activeTicker}
        loading={loading}
        error={bootError}
        trading={running && market.open}
        marketOpen={market.open}
        onSelect={setWhyFor}
      />

      {/* ---------- Main trading card ---------- */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-text-muted">
              Day-trading account · now trading{" "}
              <span className="font-semibold text-text-secondary">{activeTicker || "—"}</span>
            </p>
            <p className="stat-num mt-1 text-4xl font-medium text-text-primary md:text-5xl">
              {formatCurrency(eq)}
            </p>
            <p
              className={`text-sm font-medium ${eqChange >= 0 ? "text-status-good" : "text-status-critical"}`}
            >
              {eqChange >= 0 ? "+" : "−"}
              {formatCurrency(Math.abs(eqChange))} ({eqChangePct.toFixed(2)}%) this session
            </p>

            {equitySeries.length > 2 && (
              <span className="mt-1 block">
                <Sparkline
                  data={equitySeries}
                  positive={eqChange >= 0}
                  idKey="dt-equity"
                  width={200}
                  height={42}
                />
              </span>
            )}

            <p className="mt-1.5 text-xs text-text-muted">
              {formatCurrency(book.monthlyBudget)} allocated ·{" "}
              {formatCurrency(maxPositionValue(book))}/trade · 1 ATR stop, ratchets at 3R ·{" "}
              {formatCurrency(dailyLossCap(book))} daily cap
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
              <span className="tabular-nums">
                Price {price ? formatCurrency(price, { maxFractionDigits: 2 }) : "—"}
              </span>
              <span>·</span>
              <span>
                {decision ? statusLine(decision) : market.open ? "warming up…" : "no live prices"}
              </span>
              <span>·</span>
              <span
                className={`inline-flex items-center gap-1 ${
                  running && market.open ? "text-status-good" : "text-text-muted"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    running && market.open ? "animate-pulse bg-status-good" : "bg-text-muted"
                  }`}
                />
                {!running
                  ? "stopped"
                  : market.open
                    ? live
                      ? "trading live"
                      : "trading"
                    : "market closed"}
              </span>
            </p>

            {!market.open && (
              <p className="mt-2 rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs leading-relaxed text-text-secondary">
                <span className="font-medium text-text-primary">{market.title}.</span>{" "}
                {market.detail}{" "}
                {automate
                  ? "Automate is on, so the bot picks up by itself at the opening bell — the plan it's already prepared is at the top of this page."
                  : "Automate is off, so it will wait for you to press Start."}
              </p>
            )}
          </div>

          <div className="flex flex-col items-stretch gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={start}
                disabled={loading || running || halt.halted}
                className="inline-flex items-center gap-1.5 rounded-full bg-status-good px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                {loading ? "Scanning…" : "Start"}
              </button>
              <button
                onClick={stop}
                disabled={!running}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-surface disabled:opacity-40"
              >
                <Square size={13} /> Stop
              </button>
            </div>

            {/* The "leave it alone" switch: with this on the bot starts itself,
                keeps going, and picks back up at the next opening bell. */}
            <button
              onClick={toggleAutomate}
              role="switch"
              aria-checked={automate}
              className={`inline-flex items-center justify-between gap-3 rounded-full border px-3 py-2 text-xs font-semibold transition-colors ${
                automate
                  ? "border-brand/40 bg-brand/10 text-brand"
                  : "border-border-strong text-text-secondary hover:bg-surface"
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Bot size={14} /> Automate
              </span>
              <span
                className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${
                  automate ? "bg-brand" : "bg-border-strong"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                    automate ? "left-3.5" : "left-0.5"
                  }`}
                />
              </span>
            </button>
            <p className="max-w-[13rem] text-[10px] leading-snug text-text-muted">
              {automate
                ? "On — the bot trades on its own and resumes at the next opening bell. Nothing to watch."
                : "Off — it only runs while you press Start, and won't restart itself."}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <TradingChart
            points={chartPoints}
            position={position}
            entryIndex={entryIndexRef.current}
            rewardRatio={3}
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile label="Buying power" value={formatCurrency(buyingPower)} />
          <Tile
            label="Position"
            value={
              position ? (
                <span
                  className={`inline-flex items-center gap-1 ${position.side === "long" ? "text-status-good" : "text-status-critical"}`}
                >
                  {position.side === "long" ? <ArrowUpRight size={17} /> : <ArrowDownRight size={17} />}
                  {position.side === "long" ? "Long" : "Short"} {position.shares.toFixed(2)}
                </span>
              ) : (
                <span className="text-text-muted">Flat</span>
              )
            }
            sub={
              position
                ? `@ ${formatCurrency(position.avgPrice, { maxFractionDigits: 2 })} · ${openR.toFixed(2)}R`
                : "no position open"
            }
          />
          <Tile
            label="Realized P&L"
            value={
              <span
                className={
                  (account?.realizedPnl ?? 0) >= 0 ? "text-status-good" : "text-status-critical"
                }
              >
                {(account?.realizedPnl ?? 0) >= 0 ? "" : "−"}
                {formatCurrency(Math.abs(account?.realizedPnl ?? 0))}
              </span>
            }
          />
        </div>

        <DataModeNote
          live={live}
          marketOpen={market.open}
          stream={stream}
          barSource={activeCandidate?.barSource}
        />

        {(halt.halted || account?.halted) && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-status-critical/30 bg-status-critical/5 p-3">
            <TriangleAlert size={15} className="mt-0.5 shrink-0 text-status-critical" />
            <div className="text-xs text-text-secondary">
              <p className="font-semibold text-status-critical">
                {halt.reason === "monthly"
                  ? "Monthly drawdown limit reached — trading is stopped for the month."
                  : "Daily loss limit reached — trading is stopped for today."}
              </p>
              <p className="mt-0.5">
                {account?.haltReason ??
                  `The circuit breaker trips at ${formatCurrency(dailyLossCap(book))} (${DAILY_LOSS_CAP_PCT}% of the monthly budget). This is the guardrail working, not a bug.`}
              </p>
              {halt.reason === "daily" && (
                <button
                  onClick={() => {
                    resumeToday();
                    if (acctRef.current) {
                      acctRef.current = {
                        ...acctRef.current,
                        halted: false,
                        dayLoss: 0,
                        haltReason: undefined,
                      };
                      setAccount(acctRef.current);
                    }
                    start();
                  }}
                  className="mt-2 rounded-full border border-status-critical/40 px-3 py-1.5 text-[11px] font-semibold text-status-critical hover:bg-status-critical/10"
                >
                  Override the daily limit and keep trading
                </button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* ---------- Budget metrics + per-trade sizing ---------- */}
      <Card>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Metric label="Monthly budget" value={formatCurrency(book.monthlyBudget)} />
          <Metric label="Max per trade" value={formatCurrency(maxPositionValue(book))} />
          <Metric
            label="Risked per trade"
            value={formatCurrency(effectiveRisk)}
            hint={
              effectiveRisk < rules.riskPerTrade
                ? `Capped by the ${formatCurrency(rules.maxPositionValue)} position limit`
                : "Distance to the stop × shares"
            }
          />
          <Metric
            label="Today's P&L"
            value={`${realizedToday(book) < 0 ? "−" : ""}${formatCurrency(Math.abs(realizedToday(book)))}`}
            tone={realizedToday(book) >= 0 ? "good" : "bad"}
          />
        </dl>
      </Card>

      <SizingCard
        book={book}
        riskScore={profile.riskScore}
        recommended={recommended}
        onChoose={setMaxPerTradePct}
      />

      {/* ---------- Engine internals ---------- */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={market.open ? "What the engine sees right now" : "What the engine is waiting for"}
          />
          {!decision ? (
            // "Warming up…" forever is what this said with the market shut, which
            // reads as broken rather than idle. There is no tape to have an opinion
            // about until the bell — say that, and say what happens then.
            !market.open ? (
              <div className="py-4">
                <p className="text-sm text-text-secondary">
                  Nothing is trading, so there are no live prices to form a view on. The signal
                  below is computed from the tape itself, not from yesterday&apos;s close — it
                  starts moving the moment the market opens.
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-text-muted">
                  {COMPONENTS.map((c) => (
                    <li key={c.id} className="flex items-start gap-2">
                      <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-border-strong" />
                      <span>
                        <span className="font-medium text-text-secondary">{c.name}</span> — armed,
                        {" "}
                        {Math.round(c.weight * 100)}% of the vote
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-text-secondary">
                  It needs {WARMUP_BARS} candles of live tape before it will take a trade, so the
                  first few minutes after the open are spent watching, not buying.
                </p>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-text-muted">Warming up…</p>
            )
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-border-strong bg-surface p-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-text-muted">Net signal</p>
                  <p
                    className={`stat-num text-2xl font-medium ${
                      decision.signal === "long"
                        ? "text-status-good"
                        : decision.signal === "short"
                          ? "text-status-critical"
                          : "text-text-secondary"
                    }`}
                  >
                    {decision.net >= 0 ? "+" : ""}
                    {decision.net.toFixed(2)}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    decision.signal === "long"
                      ? "bg-status-good/10 text-status-good"
                      : decision.signal === "short"
                        ? "bg-status-critical/10 text-status-critical"
                        : "bg-surface-raised text-text-muted"
                  }`}
                >
                  {decision.signal === "long"
                    ? "Long"
                    : decision.signal === "short"
                      ? "Short"
                      : "Standing aside"}
                </span>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-text-secondary">
                {decision.explanation}
              </p>
              <ul className="space-y-2">
                {decision.votes.map((v) => (
                  <li key={v.id} className="text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-text-primary">{v.name}</span>
                      <span
                        className={`tabular-nums ${
                          v.vote > 0.05
                            ? "text-status-good"
                            : v.vote < -0.05
                              ? "text-status-critical"
                              : "text-text-muted"
                        }`}
                      >
                        {v.vote >= 0 ? "+" : ""}
                        {v.vote.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-text-muted">{v.readout}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card>
          <CardHeader title="Open position" />
          {!position ? (
            <div className="py-8 text-center">
              <ShieldCheck size={22} className="mx-auto mb-2 text-text-muted opacity-50" />
              <p className="text-sm text-text-muted">Flat — waiting for a setup worth taking.</p>
            </div>
          ) : (
            <dl className="space-y-2.5 text-sm">
              <Row label="Entry" value={formatCurrency(position.avgPrice, { maxFractionDigits: 2 })} />
              <Row
                label="Stop"
                value={formatCurrency(position.stopPrice, { maxFractionDigits: 2 })}
                tone="bad"
              />
              <Row
                label="Target (3R)"
                value={formatCurrency(position.targetPrice, { maxFractionDigits: 2 })}
                tone="good"
              />
              <Row
                label="Open P&L"
                value={`${formatCurrency((position.side === "long" ? price - position.avgPrice : position.avgPrice - price) * position.shares)} · ${openR.toFixed(2)}R`}
                tone={openR >= 0 ? "good" : "bad"}
              />
              <Row
                label="Locked in"
                value={
                  position.lockedR > 0
                    ? `${position.lockedR.toFixed(1)}R guaranteed (peak ${position.peakR.toFixed(1)}R)`
                    : "Not yet — the ratchet engages at 3R"
                }
              />
              {position.confluences.length > 0 && (
                <div className="border-t border-border pt-2">
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-text-muted">
                    Why this trade was taken
                  </p>
                  <ul className="space-y-1 text-[11px] text-text-secondary">
                    {position.confluences.map((c) => (
                      <li key={c}>• {c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </dl>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Trade log" subtitle="Every action, with the reason behind it" />
        {trades.length === 0 ? (
          <p className="py-6 text-center text-sm text-text-muted">No trades yet this session.</p>
        ) : (
          <ul className="divide-y divide-border">
            {trades.map((t) => (
              <li key={t.id} className="flex items-start gap-3 py-2.5">
                <span
                  className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    t.side === "buy"
                      ? "bg-status-good/10 text-status-good"
                      : t.side === "short"
                        ? "bg-status-critical/10 text-status-critical"
                        : t.side === "switch"
                          ? "bg-surface text-text-muted"
                          : "bg-accent-amber-soft text-accent-amber"
                  }`}
                >
                  {t.side}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-text-primary">
                    {t.ticker && <span className="font-semibold">{t.ticker} </span>}
                    {t.shares > 0 && (
                      <>
                        {t.shares.toFixed(2)} @ {formatCurrency(t.price, { maxFractionDigits: 2 })}
                      </>
                    )}
                  </p>
                  <p className="text-xs text-text-secondary">{t.reason}</p>
                </div>
                <div className="shrink-0 text-right">
                  {t.pnl != null && (
                    <p
                      className={`text-sm font-semibold tabular-nums ${t.pnl >= 0 ? "text-status-good" : "text-status-critical"}`}
                    >
                      {t.pnl >= 0 ? "+" : "−"}
                      {formatCurrency(Math.abs(t.pnl))}
                    </p>
                  )}
                  {t.rMultiple != null && (
                    <p className="text-[11px] text-text-muted">{t.rMultiple.toFixed(2)}R</p>
                  )}
                  <p className="text-[10px] text-text-muted">
                    {new Date(t.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <StrategyBreakdown book={book} rules={rules} />

      {whyFor && <WhyModal candidate={whyFor} onClose={() => setWhyFor(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function DataModeNote({
  live,
  marketOpen,
  stream,
  barSource,
}: {
  live: boolean;
  marketOpen: boolean;
  stream: StreamStatus;
  barSource?: "live" | "simulated";
}) {
  if (live) {
    // Connected is not the same as flowing. With the market shut the socket is up
    // and authenticated but no trades are printing, and claiming a live stream
    // next to a "no live prices" readout just looks broken.
    return marketOpen ? (
      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-status-good">
        <Zap size={12} />
        Live trades streaming from {stream.provider === "alpaca" ? "Alpaca" : "Finnhub"} — every
        candle is exactly {LIVE_BUCKET_MS / 1_000} seconds, quiet stretches included, so the bot
        decides on a steady clock.
      </p>
    ) : (
      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-text-muted">
        <Zap size={12} />
        Connected to {stream.provider === "alpaca" ? "Alpaca" : "Finnhub"} and waiting — real
        trades resume printing at the opening bell.
      </p>
    );
  }
  return (
    <p className="mt-3 flex items-start gap-1.5 text-[11px] text-text-muted">
      <Info size={12} className="mt-0.5 shrink-0" />
      <span>
        {stream.provider === "none" ? (
          <>
            Running on {barSource === "simulated" ? "simulated" : "5-minute"} bars. For true
            second-by-second data, add a free <code className="text-text-secondary">ALPACA_API_KEY</code>{" "}
            +<code className="text-text-secondary"> ALPACA_API_SECRET</code> (or{" "}
            <code className="text-text-secondary">FINNHUB_API_KEY</code>) to{" "}
            <code className="text-text-secondary">.env.local</code> and restart.
          </>
        ) : stream.error ? (
          <>Live feed error: {stream.error}. Falling back to replayed bars.</>
        ) : (
          <>Connecting to the live feed…</>
        )}
      </span>
    </p>
  );
}

/**
 * What the bot intends to do when trading next opens, and why.
 *
 * The screen runs off completed daily bars, so it produces the same answer at
 * midnight on a Sunday as it does at the opening bell — which means a closed
 * market is no reason to show the user an empty page. Every number here comes from
 * analysis that has already happened: the ranked candidate, the entry it's waiting
 * for, the stop it will place, and the target it's aiming at.
 */
function NextSessionPlan({
  candidates,
  loading,
  error,
  onRetry,
  market,
  book,
  automate,
  onSelect,
}: {
  candidates: Candidate[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  market: ReturnType<typeof marketStatus>;
  book: ReturnType<typeof useDayTradingBook>["book"];
  automate: boolean;
  onSelect: (c: Candidate) => void;
}) {
  const top = candidates[0];
  const rest = candidates.slice(1, 5);

  if (loading && candidates.length === 0) {
    return (
      <Card className="border-brand/30 bg-brand/5">
        <div className="flex items-center gap-2 py-2 text-sm text-text-muted">
          <Loader2 size={15} className="animate-spin" /> Running the screen for the next session…
        </div>
      </Card>
    );
  }
  if (error && candidates.length === 0) {
    return (
      <Card className="border-border-strong">
        <div className="flex flex-wrap items-center gap-3 py-2">
          <TriangleAlert size={15} className="text-text-muted" />
          <p className="text-sm text-text-muted">{error}</p>
          <button
            onClick={onRetry}
            className="rounded-lg border border-border-strong px-3 py-1.5 text-sm text-text-primary transition-colors hover:bg-surface-raised"
          >
            Retry
          </button>
        </div>
      </Card>
    );
  }
  if (!top) return null;

  // Shares are sized the same way the live engine sizes them: the stop distance
  // decides how many, capped by the per-trade limit.
  const riskBudget = Math.max(1, Math.round(dailyLossCap(book) / 4));
  const byRisk = top.levels.riskPerShare > 0 ? riskBudget / top.levels.riskPerShare : 0;
  const byCap = top.levels.entry > 0 ? maxPositionValue(book) / top.levels.entry : 0;
  const shares = Math.max(0, Math.floor(Math.min(byRisk, byCap)));

  return (
    <Card className="border-brand/30 bg-brand/5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand">
            <CalendarClock size={14} /> Plan for the next session
          </p>
          <p className="mt-0.5 text-sm text-text-secondary">
            The analysis is already done. Trading resumes {nextOpenPhrase(market)}
            {automate ? " and the bot starts itself" : " once you press Start"}.
          </p>
        </div>
        <button
          onClick={() => onSelect(top)}
          className="shrink-0 rounded-full border border-brand/40 px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/10"
        >
          Full breakdown
        </button>
      </div>

      <div className="rounded-xl border border-border-strong bg-surface p-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold text-text-primary">
            First choice: {top.ticker}
            <span className="ml-2 font-normal text-text-muted">{top.name}</span>
          </p>
          <span className="text-xs font-semibold text-brand">score {top.score.toFixed(0)}</span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <PlanLevel label="Entry above" value={top.levels.entry} tone="neutral" />
          <PlanLevel label="Stop" value={top.levels.stop} tone="bad" />
          <PlanLevel
            label={`Target (${top.levels.rewardRatio.toFixed(1)}R)`}
            value={top.levels.target}
            tone="good"
          />
          <div className="rounded-lg border border-border-strong bg-surface-raised p-2 text-center">
            <p className="text-[10px] uppercase tracking-wide text-text-muted">Size</p>
            <p className="stat-num text-sm font-semibold text-text-primary">
              {shares.toLocaleString()} sh
            </p>
            <p className="text-[10px] text-text-muted">
              ≈{formatCurrency(shares * top.levels.entry)}
            </p>
          </div>
        </div>

        {top.reasons.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Why this one
            </p>
            <ul className="space-y-1 text-[11px] leading-relaxed text-text-secondary">
              {top.reasons.slice(0, 4).map((r) => (
                <li key={r} className="flex gap-1.5">
                  <Target size={11} className="mt-0.5 shrink-0 text-brand" />
                  {r}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
          The bot won&apos;t buy at the bell. It waits for the setup to confirm on the tape —
          if {top.ticker} opens weak or the range dies, it stands aside and works down this
          list instead. Risk on the trade is capped at {formatCurrency(riskBudget)}, which is
          what the stop above is sized to cost.
        </p>
      </div>

      {rest.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            Backups, in order
          </p>
          <div className="flex flex-wrap gap-2">
            {rest.map((c) => (
              <button
                key={c.ticker}
                onClick={() => onSelect(c)}
                className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-left hover:border-brand/40"
              >
                <span className="text-xs font-semibold text-text-primary">{c.ticker}</span>
                <span className="ml-1.5 text-[10px] text-text-muted">
                  {c.metrics.relVolume.toFixed(1)}x vol · {c.metrics.atrPct.toFixed(1)}% range
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

/** "tomorrow at 9:30am ET" out of the market status line. */
function nextOpenPhrase(market: ReturnType<typeof marketStatus>): string {
  const match = market.detail.match(/Trading resumes ([^.]+)\./);
  return match ? match[1] : "at the next opening bell";
}

function PlanLevel({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "good" | "bad" | "neutral";
}) {
  const color =
    tone === "good" ? "text-status-good" : tone === "bad" ? "text-status-critical" : "text-text-primary";
  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised p-2 text-center">
      <p className="text-[10px] uppercase tracking-wide text-text-muted">{label}</p>
      <p className={`stat-num text-sm font-semibold ${color}`}>
        {formatCurrency(value, { maxFractionDigits: 2 })}
      </p>
    </div>
  );
}

function CandidateStrip({
  candidates,
  active,
  loading,
  error,
  trading,
  marketOpen,
  onSelect,
}: {
  candidates: Candidate[];
  active: string;
  loading: boolean;
  error: string | null;
  /** Whether the engine is actually working this ticker right now. */
  trading: boolean;
  marketOpen: boolean;
  onSelect: (c: Candidate) => void;
}) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs text-text-muted">
        <Radar size={14} className="text-brand" />
        {marketOpen ? "Today's" : "The next session's"} five best day-trading candidates — tap one
        for the AI breakdown
      </p>
      {loading && candidates.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <Loader2 size={14} className="animate-spin" /> Screening the market…
        </div>
      ) : error && candidates.length === 0 ? (
        <p className="text-sm text-text-muted">{error}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {candidates.map((c) => (
            <button
              key={c.ticker}
              onClick={() => onSelect(c)}
              className={`rounded-xl border p-2.5 text-left transition-colors ${
                c.ticker === active
                  ? "border-brand bg-brand/5"
                  : "border-border-strong bg-surface hover:border-brand/40"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-sm font-semibold text-text-primary">{c.ticker}</span>
                <span className="text-[10px] font-semibold text-brand">{c.score.toFixed(0)}</span>
              </div>
              <p className="truncate text-[10px] text-text-muted">{c.name}</p>
              <p className="mt-1 text-[10px] text-text-secondary">
                {c.metrics.relVolume.toFixed(1)}x vol · {c.metrics.atrPct.toFixed(1)}% range
              </p>
              {c.ticker === active && (
                <p className="mt-1 text-[10px] font-semibold text-brand">
                  {trading ? "● trading now" : "● first choice"}
                </p>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SizingCard({
  book,
  riskScore,
  recommended,
  onChoose,
}: {
  book: ReturnType<typeof useDayTradingBook>["book"];
  riskScore: number;
  recommended: { pct: number; why: string };
  onChoose: (pct: number) => void;
}) {
  const options = sizingOptions(book, riskScore);
  return (
    <Card>
      <CardHeader
        title="How much rides on a single trade"
        subtitle={`Of your ${formatCurrency(book.monthlyBudget)} monthly day-trading budget`}
      />
      <div className="grid gap-2.5 sm:grid-cols-3">
        {options.map((o) => {
          const selected = book.maxPerTradePct === o.pct;
          return (
            <button
              key={o.pct}
              onClick={() => onChoose(o.pct)}
              className={`rounded-xl border p-3 text-left transition-colors ${
                selected ? "border-brand bg-brand/5" : "border-border-strong bg-surface hover:border-brand/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-text-primary">{o.label}</span>
                {selected && <span className="text-[10px] font-bold text-brand">✓</span>}
              </div>
              {o.pct === recommended.pct && (
                <span className="mt-1 inline-block rounded-full bg-accent-amber-soft px-2 py-0.5 text-[10px] font-semibold text-accent-amber">
                  Recommended for you
                </span>
              )}
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">{o.why}</p>
            </button>
          );
        })}
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-text-secondary">
        <Info size={12} className="mt-0.5 shrink-0" />
        <span>{recommended.why}</span>
      </p>
    </Card>
  );
}

function StrategyBreakdown({
  book,
  rules,
}: {
  book: ReturnType<typeof useDayTradingBook>["book"];
  rules: TradeRules;
}) {
  return (
    <Card>
      <CardHeader
        title="The strategy, in full"
        subtitle="One strategy with several components — deciding between them is the bot's job, not yours"
      />
      <div className="space-y-3">
        {COMPONENTS.map((c) => (
          <div key={c.id} className="rounded-xl border border-border-strong bg-surface p-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-text-primary">{c.name}</p>
              <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-medium text-text-muted">
                {c.family} · {Math.round(c.weight * 100)}% weight
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">{c.description}</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
              <span className="font-medium">Implementation:</span> {c.fidelity}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-5 space-y-3">
        <h3 className="text-sm font-semibold text-text-primary">Risk management</h3>
        <RiskRow
          title="Volatility-based position sizing"
          body={`Every trade risks the same ${formatCurrency(rules.riskPerTrade)} — the stop sits one Average True Range from entry, and the share count is whatever makes that distance cost exactly that much. A jumpy stock automatically gets fewer shares than a calm one, so risk stays constant even when the market doesn't.`}
        />
        <RiskRow
          title="Hard stop on every position"
          body={`No trade is entered without a stop already placed, capped at ${formatCurrency(rules.maxPositionValue)} of exposure. Stops fill at the stop price, so a loss is one unit of risk — not whatever the next print happens to be.`}
        />
        <RiskRow
          title="The 3R ratchet"
          body="Once a trade is up three times its initial risk, that 3R is locked in as a hard floor — the bot will not give those gains back. Past that point the exit trails 2.5R behind the best level reached, so a winner keeps running instead of being cut at a fixed target."
        />
        <RiskRow
          title="Daily drawdown circuit breaker"
          body={`Trading stops for the day once ${formatCurrency(rules.dailyLossCap)} is lost — ${DAILY_LOSS_CAP_PCT}% of the monthly budget, or four consecutive full-stop losses. Stopping after a bad run is the single most valuable habit a day trader can have, so it's automatic here.`}
        />
        <RiskRow
          title="Profits leave the table"
          body={`Money made during the month is swept out to your dashboard as cash rather than recycled into more trades — ${formatCurrency(book.sweptToCash)} banked so far. Next month, about half of what was banked can be added back to the budget.`}
        />
        <RiskRow
          title="Volatility regime filter"
          body="Before any component votes, the engine checks whether conditions are tradeable at all. In dead tape a winning trade wouldn't cover the spread; in chaotic tape stops get hit by noise alone. In both cases it stands aside rather than forcing a trade."
        />
      </div>

      <p className="mt-4 rounded-xl border border-border-strong bg-surface p-3 text-[11px] leading-relaxed text-text-muted">
        <span className="font-semibold text-text-secondary">Honest limits.</span> Order-flow imbalance
        is approximated from bar internals because Level 2 depth and time-and-sales need a paid
        market-depth feed. Everything here is paper money for learning, and none of it is financial
        advice.
      </p>
    </Card>
  );
}

function RiskRow({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex gap-2.5">
      <ShieldCheck size={15} className="mt-0.5 shrink-0 text-brand" />
      <div>
        <p className="text-sm font-medium text-text-primary">{title}</p>
        <p className="text-xs leading-relaxed text-text-secondary">{body}</p>
      </div>
    </div>
  );
}

interface WhyState {
  loading: boolean;
  source?: string;
  analysis?: {
    headline: string;
    thesis: string;
    supports: string[];
    risks: string[];
    plan: string;
  };
}

function WhyModal({ candidate, onClose }: { candidate: Candidate; onClose: () => void }) {
  const [state, setState] = useState<WhyState>({ loading: true });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/market/why", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ticker: candidate.ticker,
        name: candidate.name,
        score: candidate.score,
        metrics: candidate.metrics,
        reasons: candidate.reasons,
        levels: candidate.levels,
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setState({ loading: false, source: d.source, analysis: d.analysis });
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [candidate]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border-strong bg-surface-raised p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Why ${candidate.ticker}`}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-accent-amber">
              <Sparkles size={13} /> AI breakdown
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-text-primary">
              {candidate.ticker} · {candidate.name}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-text-muted hover:bg-surface"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MiniStat label="Score" value={candidate.score.toFixed(0)} />
          <MiniStat label="Rel. volume" value={`${candidate.metrics.relVolume.toFixed(1)}x`} />
          <MiniStat label="Daily range" value={`${candidate.metrics.atrPct.toFixed(1)}%`} />
          <MiniStat label="Spread" value={`${candidate.metrics.spreadBps.toFixed(1)}bp`} />
        </div>

        {state.loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-text-muted">
            <Loader2 size={15} className="animate-spin" /> Analyzing {candidate.ticker}…
          </div>
        ) : !state.analysis ? (
          <p className="py-6 text-sm text-text-muted">Couldn&apos;t build an explanation right now.</p>
        ) : (
          <div className="space-y-3.5">
            <p className="text-sm font-semibold text-text-primary">{state.analysis.headline}</p>
            <p className="text-sm leading-relaxed text-text-secondary">{state.analysis.thesis}</p>
            {state.analysis.supports.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-status-good">
                  What has to go right
                </p>
                <ul className="space-y-1 text-xs text-text-secondary">
                  {state.analysis.supports.map((s) => (
                    <li key={s}>• {s}</li>
                  ))}
                </ul>
              </div>
            )}
            {state.analysis.risks.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-status-critical">
                  What could go wrong
                </p>
                <ul className="space-y-1 text-xs text-text-secondary">
                  {state.analysis.risks.map((s) => (
                    <li key={s}>• {s}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="rounded-xl border border-border-strong bg-surface p-3">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                How the bot would trade it
              </p>
              <p className="text-xs leading-relaxed text-text-secondary">{state.analysis.plan}</p>
            </div>
            <p className="text-[10px] text-text-muted">
              {state.source === "ai"
                ? "Generated from the measured screen data above."
                : "Built directly from the screen data (AI key not configured)."}{" "}
              Educational paper trading — not financial advice.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function NoBudget({ suggested, onSet }: { suggested: number; onSet: (v: number) => void }) {
  const [value, setValue] = useState(String(suggested || 500));
  const amount = Number(value) || 0;
  return (
    <div className="mx-auto max-w-lg space-y-4 py-10">
      <div className="text-center">
        <Bot size={30} className="mx-auto mb-2 text-brand" />
        <h1 className="text-2xl font-semibold text-text-primary">Set your day-trading budget</h1>
        <p className="mt-2 text-sm text-text-secondary">
          The bot trades this amount and nothing more. Profits are swept out to your dashboard as
          they&apos;re earned — it never risks money it already made this month.
        </p>
      </div>
      <Card>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-text-secondary">
            Monthly day-trading budget
          </span>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">$</span>
            <input
              type="number"
              min={0}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-full rounded-lg border border-border-strong bg-surface py-2.5 pl-7 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
        </label>
        {suggested > 0 && (
          <p className="mt-2 text-[11px] text-text-muted">
            Based on your finances we&apos;d suggest {formatCurrency(suggested)} — the day-trading
            share of what&apos;s safe for you to invest this month.
          </p>
        )}
        <button
          onClick={() => amount > 0 && onSet(amount)}
          disabled={amount <= 0}
          className="mt-4 w-full rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
        >
          Start trading with {formatCurrency(amount)}
        </button>
        <p className="mt-3 text-center text-[11px] text-text-muted">
          Or{" "}
          <Link href="/finances" className="text-brand hover:underline">
            update your finances
          </Link>{" "}
          and we&apos;ll size it for you.
        </p>
      </Card>
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-border-strong bg-surface p-3.5 text-center">
      <p className="text-[10px] uppercase tracking-wide text-text-muted">{label}</p>
      <p className="stat-num mt-1 text-xl font-medium text-text-primary">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-text-muted">{sub}</p>}
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "good" | "bad";
}) {
  const color =
    tone === "good" ? "text-status-good" : tone === "bad" ? "text-status-critical" : "text-text-primary";
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-text-muted">{label}</p>
      <p className={`stat-num text-xl font-medium ${color}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[10px] leading-snug text-text-muted">{hint}</p>}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border-strong bg-surface p-2 text-center">
      <p className="text-[10px] uppercase tracking-wide text-text-muted">{label}</p>
      <p className="stat-num text-sm font-semibold text-text-primary">{value}</p>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "good" | "bad" }) {
  const color =
    tone === "good" ? "text-status-good" : tone === "bad" ? "text-status-critical" : "text-text-primary";
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-text-secondary">{label}</dt>
      <dd className={`font-medium tabular-nums ${color}`}>{value}</dd>
    </div>
  );
}
