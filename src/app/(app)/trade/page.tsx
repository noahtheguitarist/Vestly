"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Loader2, TriangleAlert, ShieldCheck, Bot, ChevronDown, Sparkles, Radar } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatCurrency } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { STRATEGIES, strategyById, signalAt, indicatorReadout, recommendStrategy, type Bar } from "@/lib/trading/strategies";
import { splitAllocation } from "@/lib/trading/allocation";
import { newAccount, stepEngine, equity, type PaperAccount, type TradeEvent, type TradeRules, type Position } from "@/lib/trading/engine";
import { Sparkline } from "@/components/charts/Sparkline";
import { useIntake } from "@/lib/intake-store";
import { useProfile } from "@/lib/profile-store";

const SPEED_MS = 600;
const WARMUP = 30;
const RESCAN_EVERY = 20; // bars between market re-scans while flat

// Recent-volatility opportunity score — day trading needs movement.
function opportunity(bars: Bar[], i: number): number {
  const n = 30;
  if (i < n) return 0;
  let sum = 0;
  let sumsq = 0;
  for (let j = i - n + 1; j <= i; j++) {
    const r = bars[j - 1].c ? (bars[j].c - bars[j - 1].c) / bars[j - 1].c : 0;
    sum += r;
    sumsq += r * r;
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sumsq / n - mean * mean)) * 100;
}

export default function TradePage() {
  useAnnouncePage("Trade");
  const { intake } = useIntake();
  const { profile } = useProfile();

  const rec = useMemo(() => recommendStrategy(intake.monthlyIncome), [intake.monthlyIncome]);
  const strategy = strategyById(rec.id);

  const dayCapital = useMemo(() => {
    try {
      const raw = localStorage.getItem("ia-daytrading");
      if (raw) {
        const v = JSON.parse(raw);
        if (v?.capital > 0) return v.capital as number;
      }
    } catch {
      /* ignore */
    }
    const pool = intake.existingInvestmentsValue || 10000;
    return Math.max(2000, splitAllocation(pool, profile.riskScore).dayTrading);
  }, [intake.existingInvestmentsValue, profile.riskScore]);

  const rules: TradeRules = useMemo(
    () => ({
      maxPositionValue: Math.round(dayCapital * 0.4),
      stopLossPct: 3,
      dailyLossCap: Math.round(dayCapital * 0.2),
    }),
    [dayCapital],
  );

  const [account, setAccount] = useState<PaperAccount | null>(null);
  const [trades, setTrades] = useState<TradeEvent[]>([]);
  const [idx, setIdx] = useState(0);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<"live" | "sample">("sample");
  const [showStrategies, setShowStrategies] = useState(false);
  const [activeTicker, setActiveTicker] = useState("—");
  const [universe, setUniverse] = useState<string[]>([]);
  const [equitySeries, setEquitySeries] = useState<number[]>([]);
  const equityHistRef = useRef<number[]>([]);

  const barsByTickerRef = useRef<Record<string, Bar[]>>({});
  const activeRef = useRef("");
  const iRef = useRef(0);
  const acctRef = useRef<PaperAccount | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rulesRef = useRef(rules);
  const strategyRef = useRef(rec.id);
  const startedRef = useRef(false);

  useEffect(() => {
    rulesRef.current = rules;
  }, [rules]);
  useEffect(() => {
    strategyRef.current = rec.id;
  }, [rec.id]);

  function clearTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  function activeBars(): Bar[] {
    return barsByTickerRef.current[activeRef.current] ?? [];
  }

  function maybeSwitch(i: number) {
    const acct = acctRef.current;
    if (!acct || acct.position) return; // never switch mid-trade
    let best = activeRef.current;
    let bestScore = opportunity(activeBars(), i);
    for (const [t, bars] of Object.entries(barsByTickerRef.current)) {
      const sc = opportunity(bars, i);
      if (sc > bestScore * 1.25 && t !== activeRef.current) {
        best = t;
        bestScore = sc;
      }
    }
    if (best !== activeRef.current) {
      const from = activeRef.current;
      activeRef.current = best;
      setActiveTicker(best);
      setTrades((prev) =>
        [
          {
            id: `${Date.now()}-sw`,
            time: Date.now(),
            side: "switch" as const,
            shares: 0,
            price: 0,
            ticker: best,
            reason: `${from} went quiet — ${best} has more movement to trade`,
          },
          ...prev,
        ].slice(0, 60),
      );
    }
  }

  function tick() {
    let bars = activeBars();
    if (iRef.current >= bars.length - 1) {
      clearTimer();
      setRunning(false);
      return;
    }
    iRef.current += 1;
    const i = iRef.current;
    if (i % RESCAN_EVERY === 0) {
      maybeSwitch(i);
      bars = activeBars();
    }
    if (i >= bars.length) return;
    const price = bars[i].c;
    const sig = signalAt(strategyRef.current, bars, i);
    const acct = acctRef.current;
    if (!acct) return;
    const { account: next, trade } = stepEngine(acct, price, sig, rulesRef.current);
    // Anchor the risk/reward boxes at the entry candle.
    if (trade && (trade.side === "buy" || trade.side === "short") && next.position) {
      next.position.entryIndex = i;
    }
    acctRef.current = next;
    setAccount(next);
    setIdx(i);
    equityHistRef.current.push(equity(next, price));
    setEquitySeries(equityHistRef.current.slice(-140));
    if (trade) {
      trade.barIndex = i;
      trade.ticker = activeRef.current;
      setTrades((t) => [trade, ...t].slice(0, 60));
    }
    if (next.halted) {
      clearTimer();
      setRunning(false);
    }
  }

  function runTimer() {
    clearTimer();
    timerRef.current = setInterval(tick, SPEED_MS);
    setRunning(true);
  }

  async function boot() {
    setLoading(true);
    try {
      const res = await fetch("/api/market/scan");
      const data = await res.json();
      const results: Array<{ ticker: string; bars: Bar[] }> = data.results ?? [];
      if (results.length === 0) {
        setLoading(false);
        return;
      }
      setSource(data.source === "live" ? "live" : "sample");
      const map: Record<string, Bar[]> = {};
      results.forEach((r) => (map[r.ticker] = r.bars));
      barsByTickerRef.current = map;
      setUniverse(results.map((r) => r.ticker));
      // Pick the highest-opportunity stock at the warmup point.
      const at = WARMUP;
      let best = results[0].ticker;
      let bestScore = -1;
      for (const r of results) {
        const sc = opportunity(r.bars, Math.min(at, r.bars.length - 1));
        if (sc > bestScore) {
          best = r.ticker;
          bestScore = sc;
        }
      }
      activeRef.current = best;
      setActiveTicker(best);
      iRef.current = WARMUP;
      acctRef.current = newAccount(dayCapital);
      setAccount(acctRef.current);
      setTrades([]);
      setIdx(WARMUP);
      equityHistRef.current = [dayCapital];
      setEquitySeries([dayCapital]);
      runTimer();
    } catch {
      /* leave stopped */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    boot();
    return () => clearTimer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bars = activeBars();
  const price = account && bars.length ? bars[idx]?.c ?? 0 : 0;
  const eq = account ? equity(account, price) : 0;
  const eqChange = account ? eq - account.startingCash : 0;
  const eqChangePct = account && account.startingCash > 0 ? (eqChange / account.startingCash) * 100 : 0;
  const readout = account ? indicatorReadout(rec.id, bars, idx) : "";

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-text-primary">
            <Bot size={22} className="text-brand" /> Automated day trading
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Vestly scans the market for the best stock to trade, picks the strategy, sets the guardrails,
            and trades it for you automatically — going <span className="text-status-good">long</span> or{" "}
            <span className="text-status-critical">short</span> to aim for gains whether the price rises
            or falls. Paper money only, no real orders. Day trading is high-risk and most active traders
            underperform a simple index; this is a safe place to learn.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
            source === "live"
              ? "border-status-good/30 bg-status-good/10 text-status-good"
              : "border-border-strong bg-surface text-text-muted"
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${source === "live" ? "bg-status-good" : "bg-text-muted"}`} />
          {source === "live" ? "Live market data" : "Sample data"}
        </span>
      </div>

      {universe.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <Radar size={14} className="text-brand" />
          <span>Scanning {universe.length} stocks:</span>
          {universe.map((t) => (
            <span
              key={t}
              className={`rounded-full px-2 py-0.5 font-medium ${
                t === activeTicker ? "bg-brand text-white" : "bg-surface text-text-secondary"
              }`}
            >
              {t}
            </span>
          ))}
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-text-muted">
              Day-trading account · now trading <span className="font-semibold text-text-secondary">{activeTicker}</span>
            </p>
            <p className="stat-num mt-1 text-4xl font-medium text-text-primary">{formatCurrency(eq)}</p>
            {account && (
              <p className={`text-sm font-medium ${eqChange >= 0 ? "text-status-good" : "text-status-critical"}`}>
                {eqChange >= 0 ? "+" : ""}
                {formatCurrency(eqChange)} ({eqChangePct.toFixed(2)}%) this session
              </p>
            )}
            {equitySeries.length > 2 && (
              <span className="mt-1 block">
                <Sparkline data={equitySeries} positive={eqChange >= 0} idKey="dt-equity" width={180} height={40} />
              </span>
            )}
            <p className="mt-1 text-xs text-text-muted">
              {formatCurrency(dayCapital)} allocated · {formatCurrency(rules.maxPositionValue)}/trade ·{" "}
              {rules.stopLossPct}% stop, trails at 1:4 · {formatCurrency(rules.dailyLossCap)} daily cap
            </p>
          </div>
          <div className="flex items-center gap-2">
            {running ? (
              <button
                onClick={() => {
                  clearTimer();
                  setRunning(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-surface"
              >
                <Pause size={14} /> Pause
              </button>
            ) : (
              <button
                onClick={() => (account ? runTimer() : boot())}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-full bg-status-good px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Resume
              </button>
            )}
            <button
              onClick={boot}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-3 py-2 text-xs font-semibold text-text-secondary hover:bg-surface"
            >
              <RotateCcw size={14} /> Restart
            </button>
          </div>
        </div>

        {account && (
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
            <span>Price {formatCurrency(price, { maxFractionDigits: 2 })}</span>
            <span>·</span>
            <span>{readout}</span>
            {running && (
              <span className="inline-flex items-center gap-1 text-status-good">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-status-good" /> trading live
              </span>
            )}
          </div>
        )}

        {account ? (
          <RRChart bars={bars} idx={idx} position={account.position} trades={trades} />
        ) : (
          <div className="mt-4 flex h-[180px] items-center justify-center gap-2 text-sm text-text-muted">
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" /> Scanning the market…
              </>
            ) : (
              "Couldn't load market data — try Restart."
            )}
          </div>
        )}

        {account && (
          <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-status-critical/25" /> Risk (to stop-loss)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-brand/20" /> Reward target (1:4)
            </span>
          </div>
        )}

        {account?.halted && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-status-warning/40 bg-status-warning/10 p-2.5 text-xs text-text-primary">
            <TriangleAlert size={14} className="text-status-warning" />
            {account.haltReason}
          </div>
        )}

        {account && (
          <div className="mt-4 grid grid-cols-3 gap-3 text-center">
            <Metric label="Buying power" value={formatCurrency(account.startingCash + account.realizedPnl)} />
            <Metric
              label="Position"
              value={
                account.position
                  ? `${account.position.side === "long" ? "▲ Long" : "▼ Short"} ${account.position.shares.toFixed(2)}`
                  : "—"
              }
              sub={
                account.position
                  ? `@ ${formatCurrency(account.position.avgPrice, { maxFractionDigits: 2 })}${account.position.trailing ? " · trailing" : ""}`
                  : "flat"
              }
              tone={account.position ? (account.position.side === "long" ? "good" : "bad") : undefined}
            />
            <Metric label="Realized P&L" value={formatCurrency(account.realizedPnl)} tone={account.realizedPnl >= 0 ? "good" : "bad"} />
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <div className="mb-2 flex items-center gap-2">
            <Sparkles size={15} className="text-accent-amber" />
            <h2 className="text-sm font-semibold text-text-primary">Your strategy: {strategy.name}</h2>
            <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-text-muted">{strategy.style}</span>
          </div>
          <p className="text-sm text-text-secondary">{strategy.description}</p>
          <div className="mt-3 rounded-xl border border-brand/20 bg-brand/5 p-3">
            <p className="text-xs font-semibold text-brand">Why Vestly chose this for you</p>
            <p className="mt-1 text-xs text-text-secondary">{rec.reason}</p>
          </div>
          <button
            onClick={() => setShowStrategies((s) => !s)}
            className="mt-3 flex w-full items-center justify-between text-left text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            The other strategies Vestly can use
            <ChevronDown size={15} className={`transition-transform ${showStrategies ? "rotate-180" : ""}`} />
          </button>
          {showStrategies && (
            <div className="mt-2 space-y-2 border-t border-border pt-2">
              {STRATEGIES.filter((s) => s.id !== rec.id).map((s) => (
                <div key={s.id}>
                  <p className="text-xs font-semibold text-text-primary">
                    {s.name} <span className="font-normal text-text-muted">· {s.short}</span>
                  </p>
                  <p className="text-[11px] text-text-secondary">{s.description}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Trade log" subtitle="Every order the bot placed, and why" />
          {trades.length === 0 ? (
            <p className="py-4 text-center text-sm text-text-muted">No trades yet — warming up.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {trades.map((t) => (
                <div key={t.id} className="flex items-center gap-3 text-sm">
                  <span
                    className={`w-14 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-bold uppercase ${
                      t.side === "buy" || t.side === "cover"
                        ? "bg-status-good/15 text-status-good"
                        : t.side === "switch"
                          ? "bg-brand/15 text-brand"
                          : t.side === "stop"
                            ? "bg-status-warning/15 text-status-warning"
                            : "bg-status-critical/15 text-status-critical"
                    }`}
                  >
                    {t.side}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-text-primary">
                      {t.side === "switch"
                        ? `Now trading ${t.ticker}`
                        : `${t.ticker ? `${t.ticker} · ` : ""}${t.shares.toFixed(2)} sh @ ${formatCurrency(t.price, { maxFractionDigits: 2 })}`}
                    </span>
                    <span className="block text-[11px] text-text-muted">{t.reason}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-surface p-3 text-[11px] text-text-muted">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-brand" />
        <span>
          Paper trading only — no real money and no orders are ever placed. The risk layer (position
          caps, stop-loss, daily loss cap) runs before every order. Automated real-money trading carries
          serious risk and can require regulatory registration; Vestly keeps this a safe sandbox.
        </span>
      </div>
    </div>
  );
}

function Metric({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg border border-border-strong bg-surface p-2.5">
      <p className="text-[11px] uppercase tracking-wide text-text-muted">{label}</p>
      <p className={`mt-0.5 text-sm font-semibold ${tone === "good" ? "text-status-good" : tone === "bad" ? "text-status-critical" : "text-text-primary"}`}>
        {value}
      </p>
      {sub && <p className="text-[11px] text-text-muted">{sub}</p>}
    </div>
  );
}

/** Candlestick chart with the risk (red) and reward (green, 1:4) zones + stop-loss line, like a real
 *  trading terminal — so the user can see what the bot is risking vs. aiming for. */
function RRChart({ bars, idx, position, trades }: { bars: Bar[]; idx: number; position: Position | null; trades: TradeEvent[] }) {
  const windowSize = 70;
  const start = Math.max(0, idx - windowSize + 1);
  const slice = bars.slice(start, idx + 1);
  if (slice.length < 2) return <div className="mt-4 h-[220px]" />;

  const W = 560;
  const H = 220;
  const pad = 6;
  let min = Math.min(...slice.map((b) => b.l));
  let max = Math.max(...slice.map((b) => b.h));

  let entry = 0;
  let stop = 0;
  let target = 0;
  if (position) {
    entry = position.avgPrice;
    stop = position.stopPrice;
    const riskDist = Math.abs(entry - stop) || entry * 0.01;
    target = position.side === "long" ? entry + 4 * riskDist : entry - 4 * riskDist;
    min = Math.min(min, stop, target, entry);
    max = Math.max(max, stop, target, entry);
  }
  const range = max - min || 1;
  const yOf = (v: number) => pad + (H - 2 * pad) - ((v - min) / range) * (H - 2 * pad);
  const slot = W / slice.length;
  const bodyW = Math.max(1.5, slot * 0.6);

  // Boxes start at the entry candle and extend to the current bar (they grow as the trade runs).
  const entryK = position?.entryIndex !== undefined ? position.entryIndex - start : 0;
  const zoneX = Math.max(0, Math.min(W, entryK * slot + slot / 2));
  const zoneW = Math.max(0, W - zoneX);

  return (
    <div className="mt-4 overflow-hidden">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 220 }} aria-hidden="true">
        {/* Risk & reward zones — anchored at entry, extending to now */}
        {position && (
          <>
            <rect x={zoneX} width={zoneW} y={Math.min(yOf(entry), yOf(stop))} height={Math.abs(yOf(entry) - yOf(stop))} fill="var(--status-critical)" fillOpacity="0.13" />
            <rect x={zoneX} width={zoneW} y={Math.min(yOf(entry), yOf(target))} height={Math.abs(yOf(entry) - yOf(target))} fill="var(--brand)" fillOpacity="0.12" />
            {/* entry (from entry point), stop & target level lines */}
            <line x1={zoneX} x2={W} y1={yOf(entry)} y2={yOf(entry)} stroke="var(--text-muted)" strokeWidth="0.75" strokeDasharray="3 3" />
            <line x1={0} x2={W} y1={yOf(stop)} y2={yOf(stop)} stroke="var(--status-critical)" strokeWidth="1" />
            <line x1={zoneX} x2={W} y1={yOf(target)} y2={yOf(target)} stroke="var(--status-good)" strokeWidth="0.75" strokeDasharray="4 3" />
          </>
        )}

        {/* Candles */}
        {slice.map((b, k) => {
          const x = k * slot + slot / 2;
          const up = b.c >= b.o;
          const color = up ? "var(--status-good)" : "var(--status-critical)";
          const bodyTop = yOf(Math.max(b.o, b.c));
          const bodyH = Math.max(1, Math.abs(yOf(b.o) - yOf(b.c)));
          return (
            <g key={k}>
              <line x1={x} x2={x} y1={yOf(b.h)} y2={yOf(b.l)} stroke={color} strokeWidth="0.8" />
              <rect x={x - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} />
            </g>
          );
        })}

        {/* Trade entry markers */}
        {trades
          .filter((t) => t.side !== "switch" && t.price > 0 && t.barIndex !== undefined && t.barIndex >= start && t.barIndex <= idx)
          .map((t) => {
            const k = (t.barIndex as number) - start;
            const x = k * slot + slot / 2;
            const bull = t.side === "buy" || t.side === "cover";
            const y = yOf(t.price);
            const dy = bull ? 8 : -8;
            const fill = bull ? "var(--status-good)" : "var(--status-critical)";
            return <polygon key={t.id} points={`${x},${y + (bull ? 6 : -6)} ${x - 4},${y + dy} ${x + 4},${y + dy}`} fill={fill} />;
          })}

        {/* SL & TP labels */}
        {position && (
          <>
            <g>
              <rect x={W - 34} y={yOf(stop) - 8} width={32} height={16} rx={3} fill="var(--status-critical)" />
              <text x={W - 18} y={yOf(stop) + 4} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700">
                SL
              </text>
            </g>
            <g>
              <rect x={W - 34} y={yOf(target) - 8} width={32} height={16} rx={3} fill="var(--status-good)" />
              <text x={W - 18} y={yOf(target) + 4} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700">
                TP
              </text>
            </g>
          </>
        )}
      </svg>
    </div>
  );
}
