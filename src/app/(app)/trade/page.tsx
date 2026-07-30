"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Loader2, TriangleAlert, ShieldCheck, Bot, ChevronDown, Sparkles } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatCurrency } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { STRATEGIES, strategyById, signalAt, indicatorReadout, recommendStrategy, type Bar } from "@/lib/trading/strategies";
import { splitAllocation } from "@/lib/trading/allocation";
import { newAccount, stepEngine, equity, type PaperAccount, type TradeEvent, type TradeRules } from "@/lib/trading/engine";
import { useIntake } from "@/lib/intake-store";
import { useProfile } from "@/lib/profile-store";

const SPEED_MS = 600;
const WARMUP = 26;
const TICKER = "AAPL";

export default function TradePage() {
  useAnnouncePage("Trade");
  const { intake } = useIntake();
  const { profile } = useProfile();

  // Vestly picks the strategy for the user (no choosing) based on income.
  const rec = useMemo(() => recommendStrategy(intake.monthlyIncome), [intake.monthlyIncome]);
  const strategy = strategyById(rec.id);

  // Day-trading capital: from the onboarding split if present, else derive it.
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

  const barsRef = useRef<Bar[]>([]);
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

  function tick() {
    const bars = barsRef.current;
    if (iRef.current >= bars.length - 1) {
      clearTimer();
      setRunning(false);
      return;
    }
    iRef.current += 1;
    const i = iRef.current;
    const price = bars[i].c;
    const sig = signalAt(strategyRef.current, bars, i);
    const acct = acctRef.current;
    if (!acct) return;
    const { account: next, trade } = stepEngine(acct, price, sig, rulesRef.current);
    acctRef.current = next;
    setAccount(next);
    setIdx(i);
    if (trade) setTrades((t) => [trade, ...t].slice(0, 60));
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
      const res = await fetch(`/api/market/intraday?ticker=${TICKER}`);
      const data = await res.json();
      const bars: Bar[] = data.bars ?? [];
      if (bars.length < WARMUP + 5) {
        setLoading(false);
        return;
      }
      setSource(data.source === "live" ? "live" : "sample");
      barsRef.current = bars;
      iRef.current = WARMUP;
      acctRef.current = newAccount(dayCapital);
      setAccount(acctRef.current);
      setTrades([]);
      setIdx(WARMUP);
      runTimer();
    } catch {
      /* leave stopped */
    } finally {
      setLoading(false);
    }
  }

  // Auto-run on load (fully automated). Guard against React strict-mode double invoke.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    boot();
    return () => clearTimer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const price = account && barsRef.current.length ? barsRef.current[idx].c : 0;
  const eq = account ? equity(account, price) : 0;
  const eqChange = account ? eq - account.startingCash : 0;
  const eqChangePct = account && account.startingCash > 0 ? (eqChange / account.startingCash) * 100 : 0;
  const readout = account ? indicatorReadout(rec.id, barsRef.current, idx) : "";

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-text-primary">
            <Bot size={22} className="text-brand" /> Automated day trading
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Vestly picks the strategy, sets the guardrails, and trades {TICKER} for you automatically —
            going <span className="text-status-good">long</span> or{" "}
            <span className="text-status-critical">short</span> to aim for gains whether the price rises
            or falls. Paper money only, no real orders. Day trading is high-risk and most active traders
            underperform a simple index; this is a safe place to learn how it works.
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

      {/* Hero: allocated capital + live P&L */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-text-muted">Day-trading account · {TICKER}</p>
            <p className="stat-num mt-1 text-4xl font-medium text-text-primary">{formatCurrency(eq)}</p>
            {account && (
              <p className={`text-sm font-medium ${eqChange >= 0 ? "text-status-good" : "text-status-critical"}`}>
                {eqChange >= 0 ? "+" : ""}
                {formatCurrency(eqChange)} ({eqChangePct.toFixed(2)}%) this session
              </p>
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
          <TradeChart closes={barsRef.current.map((b) => b.c)} idx={idx} />
        ) : (
          <div className="mt-4 flex h-[160px] items-center justify-center gap-2 text-sm text-text-muted">
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" /> Starting your bot…
              </>
            ) : (
              "Couldn't load market data — try Restart."
            )}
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
        {/* Strategy explanation */}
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

        {/* Trade log */}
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
