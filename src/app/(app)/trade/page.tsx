"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Square, RotateCcw, Loader2, TriangleAlert, ShieldCheck, Bot } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatCurrency } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { STRATEGIES, signalAt, indicatorReadout } from "@/lib/trading/strategies";
import {
  newAccount,
  stepEngine,
  equity,
  type PaperAccount,
  type TradeEvent,
  type TradeRules,
} from "@/lib/trading/engine";

const SPEED_MS = 600;
const WARMUP = 25;

export default function TradePage() {
  useAnnouncePage("Trade");

  const [ticker, setTicker] = useState("AAPL");
  const [strategyId, setStrategyId] = useState("sma");
  const [startingCash, setStartingCash] = useState("10000");
  const [maxPosition, setMaxPosition] = useState("4000");
  const [stopLoss, setStopLoss] = useState("3");
  const [dailyCap, setDailyCap] = useState("500");

  const [account, setAccount] = useState<PaperAccount | null>(null);
  const [trades, setTrades] = useState<TradeEvent[]>([]);
  const [idx, setIdx] = useState(0);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [source, setSource] = useState<"live" | "sample">("sample");
  const [error, setError] = useState<string | null>(null);

  // Loop working state kept in refs to avoid stale closures.
  const closesRef = useRef<number[]>([]);
  const iRef = useRef(0);
  const acctRef = useRef<PaperAccount | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const strategyRef = useRef(strategyId);
  const rulesRef = useRef<TradeRules>({ maxPositionValue: 4000, stopLossPct: 3, dailyLossCap: 500 });

  useEffect(() => {
    strategyRef.current = strategyId;
  }, [strategyId]);
  useEffect(() => {
    rulesRef.current = {
      maxPositionValue: Number(maxPosition) || 0,
      stopLossPct: Number(stopLoss) || 0,
      dailyLossCap: Number(dailyCap) || 0,
    };
  }, [maxPosition, stopLoss, dailyCap]);
  useEffect(() => () => stopLoop(), []);

  function stopLoop() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setRunning(false);
  }

  function tick() {
    const closes = closesRef.current;
    if (iRef.current >= closes.length - 1) {
      stopLoop();
      return;
    }
    iRef.current += 1;
    const i = iRef.current;
    const price = closes[i];
    const sig = signalAt(strategyRef.current, closes, i);
    const acct = acctRef.current;
    if (!acct) return;
    const { account: next, trade } = stepEngine(acct, price, sig, rulesRef.current);
    acctRef.current = next;
    setAccount(next);
    setIdx(i);
    if (trade) setTrades((t) => [trade, ...t].slice(0, 60));
    if (next.halted) stopLoop();
  }

  async function start() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/market/intraday?ticker=${encodeURIComponent(ticker.trim() || "AAPL")}`);
      const data = await res.json();
      const closes: number[] = (data.bars ?? []).map((b: { c: number }) => b.c);
      if (closes.length < WARMUP + 5) {
        setError("Not enough intraday data for this ticker — try a large, liquid one like AAPL or MSFT.");
        setLoading(false);
        return;
      }
      setSource(data.source === "live" ? "live" : "sample");
      closesRef.current = closes;
      iRef.current = WARMUP;
      acctRef.current = newAccount(Number(startingCash) || 10000);
      setAccount(acctRef.current);
      setTrades([]);
      setIdx(WARMUP);
      setRunning(true);
      timerRef.current = setInterval(tick, SPEED_MS);
    } catch {
      setError("Couldn't load market data. Try again.");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    stopLoop();
    acctRef.current = null;
    closesRef.current = [];
    setAccount(null);
    setTrades([]);
    setIdx(0);
  }

  const price = account && closesRef.current.length ? closesRef.current[idx] : 0;
  const eq = account ? equity(account, price) : 0;
  const eqChange = account ? eq - account.startingCash : 0;
  const eqChangePct = account && account.startingCash > 0 ? (eqChange / account.startingCash) * 100 : 0;
  const readout = account ? indicatorReadout(strategyId, closesRef.current, idx) : "";
  const strategy = STRATEGIES.find((s) => s.id === strategyId);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-text-primary">
            <Bot size={22} className="text-brand" /> Auto-trader
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Pick a strategy and risk rules, then let it trade a stock automatically on live market
            data. This is a paper sandbox — no real money, no real orders. Most active traders
            underperform a simple index over time; the point here is to learn how a strategy behaves,
            safely.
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

      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        {/* Controls */}
        <div className="space-y-5">
          <Card>
            <CardHeader title="Strategy" />
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-text-secondary">Stock to trade</span>
                <input
                  value={ticker}
                  onChange={(e) => setTicker(e.target.value.toUpperCase())}
                  disabled={running}
                  className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-60"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-text-secondary">Strategy</span>
                <select
                  value={strategyId}
                  onChange={(e) => setStrategyId(e.target.value)}
                  disabled={running}
                  className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-60"
                >
                  {STRATEGIES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              {strategy && <p className="text-xs text-text-muted">{strategy.description}</p>}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Risk rules"
              subtitle="Checked before every order — this is what keeps a bot from blowing up."
            />
            <div className="space-y-3">
              <RuleInput label="Starting cash" prefix="$" value={startingCash} onChange={setStartingCash} disabled={running} />
              <RuleInput label="Max per position" prefix="$" value={maxPosition} onChange={setMaxPosition} disabled={running} hint="Largest amount in one trade" />
              <RuleInput label="Stop-loss" suffix="%" value={stopLoss} onChange={setStopLoss} disabled={running} hint="Auto-sell if a position drops this much" />
              <RuleInput label="Daily loss cap" prefix="$" value={dailyCap} onChange={setDailyCap} disabled={running} hint="Halt trading after losing this much" />
            </div>
          </Card>

          <div className="flex gap-2">
            {!running ? (
              <button
                onClick={start}
                disabled={loading}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-status-good py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {loading ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                {account ? "Run again" : "Start auto-trading"}
              </button>
            ) : (
              <button
                onClick={stopLoop}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-status-critical py-2.5 text-sm font-semibold text-white hover:opacity-90"
              >
                <Square size={16} /> Stop
              </button>
            )}
            {account && !running && (
              <button
                onClick={reset}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border-strong px-4 py-2.5 text-xs font-semibold text-text-secondary hover:bg-surface"
              >
                <RotateCcw size={14} /> Reset
              </button>
            )}
          </div>
          {error && <p className="text-xs text-status-critical">{error}</p>}
        </div>

        {/* Live view */}
        <div className="space-y-5">
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-text-muted">{ticker} · account equity</p>
                <p className="stat-num text-3xl font-medium text-text-primary">{formatCurrency(eq)}</p>
                {account && (
                  <p className={`text-sm font-medium ${eqChange >= 0 ? "text-status-good" : "text-status-critical"}`}>
                    {eqChange >= 0 ? "+" : ""}
                    {formatCurrency(eqChange)} ({eqChangePct.toFixed(2)}%)
                  </p>
                )}
              </div>
              <div className="text-right text-xs text-text-muted">
                {account && <p>Price {formatCurrency(price, { maxFractionDigits: 2 })}</p>}
                {account && <p className="mt-0.5">{readout}</p>}
                {running && (
                  <p className="mt-1 inline-flex items-center gap-1 text-status-good">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-status-good" /> trading
                  </p>
                )}
              </div>
            </div>

            {account ? (
              <TradeChart closes={closesRef.current} idx={idx} />
            ) : (
              <div className="mt-4 flex h-[180px] flex-col items-center justify-center gap-2 text-center text-sm text-text-muted">
                <Bot size={26} className="opacity-40" />
                <p>Set your strategy and risk rules, then press Start.</p>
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
                <Metric label="Cash" value={formatCurrency(account.cash)} />
                <Metric
                  label="Position"
                  value={account.position ? `${account.position.shares.toFixed(2)} sh` : "—"}
                  sub={account.position ? `@ ${formatCurrency(account.position.avgPrice, { maxFractionDigits: 2 })}` : "flat"}
                />
                <Metric
                  label="Realized P&L"
                  value={formatCurrency(account.realizedPnl)}
                  tone={account.realizedPnl >= 0 ? "good" : "bad"}
                />
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Trade log" subtitle="Every order the bot placed, and why" />
            {trades.length === 0 ? (
              <p className="py-4 text-center text-sm text-text-muted">No trades yet.</p>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {trades.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 text-sm">
                    <span
                      className={`w-12 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-bold uppercase ${
                        t.side === "buy"
                          ? "bg-status-good/15 text-status-good"
                          : t.side === "stop"
                            ? "bg-status-warning/15 text-status-warning"
                            : "bg-status-critical/15 text-status-critical"
                      }`}
                    >
                      {t.side}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-text-primary">
                        {t.shares.toFixed(2)} sh @ {formatCurrency(t.price, { maxFractionDigits: 2 })}
                      </span>
                      <span className="block text-[11px] text-text-muted">{t.reason}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="flex items-start gap-2 rounded-xl bg-surface p-3 text-[11px] text-text-muted">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-brand" />
            <span>
              Paper trading only — no real money and no orders are ever placed. Automated trading with
              real money carries serious risk and can require regulatory registration; Vestly keeps this
              a safe sandbox for learning.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function RuleInput({
  label,
  value,
  onChange,
  prefix,
  suffix,
  hint,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-text-secondary">{label}</span>
      <div className="relative">
        {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">{prefix}</span>}
        <input
          type="number"
          min={0}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className={`w-full rounded-lg border border-border-strong bg-surface py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-60 ${
            prefix ? "pl-7" : "pl-3"
          } ${suffix ? "pr-8" : "pr-3"}`}
        />
        {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted">{suffix}</span>}
      </div>
      {hint && <span className="mt-1 block text-[11px] text-text-muted">{hint}</span>}
    </label>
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

function TradeChart({ closes, idx }: { closes: number[]; idx: number }) {
  const windowSize = 80;
  const start = Math.max(0, idx - windowSize + 1);
  const slice = closes.slice(start, idx + 1);
  if (slice.length < 2) return <div className="mt-4 h-[180px]" />;

  const W = 560;
  const H = 180;
  const min = Math.min(...slice);
  const max = Math.max(...slice);
  const range = max - min || 1;
  const stepX = W / (slice.length - 1);
  const xy = (v: number, i: number) => [i * stepX, H - 6 - ((v - min) / range) * (H - 12)] as const;
  const line = slice.map((v, i) => `${i === 0 ? "M" : "L"}${xy(v, i)[0].toFixed(1)},${xy(v, i)[1].toFixed(1)}`).join(" ");
  const [lx, ly] = xy(slice[slice.length - 1], slice.length - 1);
  const rising = slice[slice.length - 1] >= slice[0];
  const color = rising ? "var(--status-good)" : "var(--status-critical)";

  return (
    <div className="mt-4 overflow-hidden">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 180 }} aria-hidden="true">
        <path d={`${line} L${W},${H} L0,${H} Z`} fill={color} fillOpacity="0.08" />
        <path d={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx={lx} cy={ly} r="3.5" fill={color} />
      </svg>
    </div>
  );
}
