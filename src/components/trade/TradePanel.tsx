"use client";

import { useMemo, useState } from "react";
import { X, CheckCircle2, Info } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { SecurityType } from "@/lib/types";

type Side = "buy" | "sell";
type Mode = "shares" | "dollars";
type Step = "input" | "confirm" | "done";

export function TradePanel({
  security,
  cash,
  sharesOwned,
  onBuy,
  onSell,
  onClose,
  initialSide = "buy",
}: {
  security: { ticker: string; name: string; type: SecurityType; price: number };
  cash: number;
  sharesOwned: number;
  onBuy: (shares: number) => void;
  onSell: (shares: number) => void;
  onClose: () => void;
  initialSide?: Side;
}) {
  const [side, setSide] = useState<Side>(initialSide);
  const [mode, setMode] = useState<Mode>("dollars");
  const [amount, setAmount] = useState("");
  const [step, setStep] = useState<Step>("input");

  const price = security.price;
  const shares = useMemo(() => {
    const n = Number(amount);
    if (!n || n <= 0) return 0;
    return mode === "shares" ? n : n / price;
  }, [amount, mode, price]);

  const estCost = shares * price;
  const maxBuyShares = price > 0 ? cash / price : 0;

  const error = useMemo(() => {
    if (shares <= 0) return null;
    if (side === "buy" && estCost > cash + 0.01) {
      return `That's more than your available cash (${formatCurrency(cash)}).`;
    }
    if (side === "sell" && shares > sharesOwned + 0.00001) {
      return `You only own ${sharesOwned.toFixed(4).replace(/\.?0+$/, "")} shares.`;
    }
    return null;
  }, [side, shares, estCost, cash, sharesOwned]);

  const canReview = shares > 0 && !error;

  function execute() {
    if (side === "buy") onBuy(shares);
    else onSell(shares);
    setStep("done");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-2xl border border-border-strong bg-surface-raised p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">
              Trade {security.ticker}
            </h2>
            <p className="text-xs text-text-muted">
              {security.name} · {formatCurrency(price, { maxFractionDigits: 2 })}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-text-muted hover:bg-surface" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {step === "done" ? (
          <div className="space-y-4 py-4 text-center">
            <CheckCircle2 size={44} className="mx-auto text-status-good" />
            <div>
              <p className="text-lg font-semibold text-text-primary">
                {side === "buy" ? "Bought" : "Sold"} {shares.toFixed(4).replace(/\.?0+$/, "")}{" "}
                shares of {security.ticker}
              </p>
              <p className="mt-1 text-sm text-text-secondary">
                {side === "buy" ? "Spent" : "Received"} {formatCurrency(estCost)} · new cash balance{" "}
                {formatCurrency(side === "buy" ? cash - estCost : cash + estCost)}
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-full rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Done
            </button>
          </div>
        ) : step === "confirm" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border-strong bg-surface p-4 text-sm">
              <Row label="Action" value={side === "buy" ? "Buy" : "Sell"} />
              <Row label="Security" value={`${security.ticker} · ${security.name}`} />
              <Row label="Shares" value={shares.toFixed(4).replace(/\.?0+$/, "")} />
              <Row label="Price" value={formatCurrency(price, { maxFractionDigits: 2 })} />
              <Row label={side === "buy" ? "Total cost" : "Total proceeds"} value={formatCurrency(estCost)} strong />
              <Row
                label="Cash after"
                value={formatCurrency(side === "buy" ? cash - estCost : cash + estCost)}
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setStep("input")}
                className="flex-1 rounded-full border border-border-strong py-2.5 text-sm font-medium text-text-secondary hover:bg-surface"
              >
                Back
              </button>
              <button
                onClick={execute}
                className={`flex-1 rounded-full py-2.5 text-sm font-semibold text-white ${
                  side === "buy" ? "bg-status-good hover:opacity-90" : "bg-status-critical hover:opacity-90"
                }`}
              >
                Confirm {side}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Buy / Sell */}
            <div className="inline-flex w-full rounded-full border border-border-strong bg-surface p-0.5 text-sm">
              {(["buy", "sell"] as Side[]).map((s) => (
                <button
                  key={s}
                  onClick={() => setSide(s)}
                  className={`flex-1 rounded-full py-1.5 font-medium capitalize transition-colors ${
                    side === s
                      ? s === "buy"
                        ? "bg-status-good text-white"
                        : "bg-status-critical text-white"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            {/* Amount */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-medium text-text-secondary">
                  Amount to {side}
                </span>
                <div className="inline-flex rounded-full border border-border-strong p-0.5 text-[11px]">
                  {(["dollars", "shares"] as Mode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMode(m)}
                      className={`rounded-full px-2.5 py-0.5 font-medium capitalize ${
                        mode === m ? "bg-brand text-white" : "text-text-muted"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                {mode === "dollars" && (
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">$</span>
                )}
                <input
                  type="number"
                  min={0}
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={mode === "dollars" ? "0.00" : "0"}
                  className={`w-full rounded-lg border border-border-strong bg-surface py-2.5 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40 ${
                    mode === "dollars" ? "pl-7" : "pl-3"
                  }`}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                <span>
                  {side === "buy"
                    ? `Cash available: ${formatCurrency(cash)}`
                    : `You own: ${sharesOwned.toFixed(4).replace(/\.?0+$/, "")} shares`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setAmount(
                      mode === "dollars"
                        ? String(Math.floor((side === "buy" ? cash : sharesOwned * price) * 100) / 100)
                        : String(side === "buy" ? Math.floor(maxBuyShares * 10000) / 10000 : sharesOwned),
                    )
                  }
                  className="font-medium text-brand hover:underline"
                >
                  Max
                </button>
              </div>
            </div>

            {shares > 0 && (
              <p className="text-sm text-text-secondary">
                {mode === "dollars"
                  ? `≈ ${shares.toFixed(4).replace(/\.?0+$/, "")} shares`
                  : `≈ ${formatCurrency(estCost)}`}{" "}
                at {formatCurrency(price, { maxFractionDigits: 2 })}/share
              </p>
            )}

            {error && <p className="text-xs text-status-critical">{error}</p>}

            <button
              disabled={!canReview}
              onClick={() => setStep("confirm")}
              className="w-full rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-40"
            >
              Review order
            </button>

            <div className="flex items-start gap-1.5 rounded-lg bg-surface p-2.5 text-[11px] text-text-muted">
              <Info size={13} className="mt-0.5 shrink-0" />
              <span>
                Simulated trading — no real money changes hands and no order is placed. This is for
                learning and planning, like a paper-trading account.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-text-muted">{label}</span>
      <span className={strong ? "font-semibold text-text-primary" : "text-text-primary"}>{value}</span>
    </div>
  );
}
