"use client";

// What the user already owns.
//
// This replaced a single "already investing per month" box, which told us a flow
// when what the recommender actually needs is a position: someone with $9,000 in an
// S&P 500 fund does not need a tenth thousand of the same thing, and no monthly
// figure can express that. Each row is a real ticker looked up against the live
// market, entered either as a share count or a dollar value — whichever the user
// happens to know off the top of their head.

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { ExistingHolding, SecurityType } from "@/lib/types";

interface SearchResult {
  ticker: string;
  name: string;
  type: SecurityType;
  price?: number;
}

/** How the user is telling us the size of a holding. */
type Mode = "shares" | "value";

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40";

export function ExistingHoldings({
  holdings,
  onChange,
}: {
  holdings: ExistingHolding[];
  onChange: (next: ExistingHolding[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const total = holdings.reduce((s, h) => s + h.value, 0);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-medium text-text-secondary">
            What you already own
          </span>
          <p className="text-[11px] text-text-muted">
            Investments you hold today — anywhere, not just here. We use these to avoid
            recommending more of what you&apos;re already heavy in.
          </p>
        </div>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand hover:underline"
          >
            <Plus size={14} /> Add holding
          </button>
        )}
      </div>

      {holdings.length === 0 && !adding && (
        <p className="text-xs text-text-muted">
          Nothing on file. If you don&apos;t hold anything yet, leave this empty — that&apos;s a
          perfectly normal starting point.
        </p>
      )}

      <div className="space-y-2">
        {holdings.map((h) => (
          <div
            key={h.ticker}
            className="flex items-center gap-3 rounded-lg border border-border-strong bg-surface p-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-text-primary">
                {h.ticker}
                <span className="ml-2 text-[10px] font-medium uppercase tracking-wide text-text-muted">
                  {h.type}
                </span>
              </p>
              <p className="truncate text-[11px] text-text-muted">{h.name}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-medium tabular-nums text-text-primary">
                {formatCurrency(h.value)}
              </p>
              {h.shares != null && (
                <p className="text-[11px] text-text-muted tabular-nums">
                  {h.shares.toLocaleString(undefined, { maximumFractionDigits: 4 })} shares
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onChange(holdings.filter((x) => x.ticker !== h.ticker))}
              className="rounded-lg p-2 text-text-muted hover:bg-status-critical/10 hover:text-status-critical"
              aria-label={`Remove ${h.ticker}`}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>

      {adding && (
        <AddHoldingRow
          existing={holdings.map((h) => h.ticker)}
          onCancel={() => setAdding(false)}
          onAdd={(h) => {
            onChange([...holdings.filter((x) => x.ticker !== h.ticker), h]);
            setAdding(false);
          }}
        />
      )}

      {holdings.length > 0 && (
        <p className="mt-2 text-[11px] text-text-secondary">
          <span className="font-medium text-text-primary">{formatCurrency(total)}</span> already
          invested across {holdings.length} holding{holdings.length === 1 ? "" : "s"}.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function AddHoldingRow({
  existing,
  onAdd,
  onCancel,
}: {
  existing: string[];
  onAdd: (h: ExistingHolding) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<SearchResult | null>(null);
  const [mode, setMode] = useState<Mode>("value");
  const [amount, setAmount] = useState("");
  /** A price the user typed, for the rare ticker no provider will quote. */
  const [typedPrice, setTypedPrice] = useState("");
  const [pricing, setPricing] = useState(false);
  const seq = useRef(0);

  /**
   * Fetches today's price for a ticker.
   *
   * `/api/market/price` and not `/api/market/security`: the latter builds a whole
   * Security — a decade of history, the narrative, the 52-week range — off a
   * five-a-minute budget shared with whole-market screening, so it routinely took
   * a minute or returned a 503 for a question as small as "what's one share worth".
   * When that happened the price stayed at zero, "# of shares" was unusable, and
   * the holding showed no current value.
   */
  const fetchPrice = useCallback(async (ticker: string) => {
    setPricing(true);
    try {
      const res = await fetch(`/api/market/price?ticker=${encodeURIComponent(ticker)}`);
      if (!res.ok) return;
      const data = await res.json();
      const price = Number(data?.price);
      if (price > 0) {
        setPicked((p) => (p && p.ticker === ticker ? { ...p, price } : p));
      }
    } catch {
      // Dollar value still works without a price.
    } finally {
      setPricing(false);
    }
  }, []);

  /**
   * Picks a ticker, and prices it.
   *
   * The price is re-fetched even when the search result carried one: search prices
   * are a best-effort bonus taken from a batch snapshot that is often skipped
   * entirely, and this is the one ticker the user actually cares about.
   */
  const choose = useCallback(
    async (result: SearchResult) => {
      setPicked(result);
      setMode("shares");
      setTypedPrice("");
      await fetchPrice(result.ticker);
    },
    [fetchPrice],
  );

  const search = useCallback(async (q: string) => {
    const mine = ++seq.current;
    setSearching(true);
    try {
      const res = await fetch(`/api/market/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      // A slower earlier request must not overwrite a newer one's results.
      if (mine === seq.current) setResults((data.results ?? []).slice(0, 8));
    } catch {
      if (mine === seq.current) setResults([]);
    } finally {
      if (mine === seq.current) setSearching(false);
    }
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (picked || q.length < 1) {
      setResults([]);
      return;
    }
    const id = setTimeout(() => void search(q), 250);
    return () => clearTimeout(id);
  }, [query, picked, search]);

  const num = Number(amount) || 0;
  const livePrice = picked?.price ?? 0;
  /**
   * The price actually used, live or hand-entered.
   *
   * Share counts need a price to become dollars, and this control used to disable
   * "# of shares" whenever the lookup came back empty — which read as a broken
   * button, since nothing about a greyed-out toggle says "the market feed didn't
   * answer". The user is now asked for the one missing number instead, so the
   * answer most people actually have to hand is never taken off the table.
   */
  const price = livePrice > 0 ? livePrice : Number(typedPrice) || 0;
  /** True once a ticker is chosen but no price exists and none is still coming. */
  const needsPrice = picked != null && livePrice <= 0 && !pricing;

  const value = mode === "value" ? num : num * price;
  const valid = picked != null && value > 0;

  /**
   * Switches how the amount is being entered, converting what's already typed.
   *
   * Without the conversion the digits stay put and quietly change meaning: 12
   * shares of a $700 fund becomes twelve dollars of it, and the holding is entered
   * ~700x too small with nothing on screen to suggest anything happened.
   */
  function switchMode(next: Mode) {
    if (next !== mode && num > 0 && price > 0) {
      const converted = next === "value" ? num * price : num / price;
      setAmount(String(Math.round(converted * 10_000) / 10_000));
    }
    setMode(next);
  }

  return (
    <div className="mt-2 rounded-lg border border-brand/30 bg-brand/5 p-3">
      {!picked ? (
        <>
          <label className="relative block">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              className={`${inputClass} pl-9`}
              placeholder="Search a ticker or company — e.g. VOO, Apple, bond fund"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            {searching && (
              <Loader2
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-text-muted"
              />
            )}
          </label>

          {results.length > 0 && (
            <ul className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-border-strong bg-surface">
              {results.map((r) => {
                const already = existing.includes(r.ticker.toUpperCase());
                return (
                  <li key={r.ticker}>
                    <button
                      type="button"
                      disabled={already}
                      onClick={() => void choose(r)}
                      className="flex w-full items-center justify-between gap-3 border-b border-border px-3 py-2 text-left last:border-0 hover:bg-surface-raised disabled:opacity-40"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-text-primary">
                          {r.ticker}
                          {already && (
                            <span className="ml-2 text-[10px] font-normal text-text-muted">
                              already added
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-[11px] text-text-muted">{r.name}</span>
                      </span>
                      {r.price != null && (
                        <span className="shrink-0 text-xs tabular-nums text-text-secondary">
                          {formatCurrency(r.price, { maxFractionDigits: 2 })}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {!searching && query.trim().length > 0 && results.length === 0 && (
            <p className="mt-2 text-[11px] text-text-muted">
              Nothing matching “{query.trim()}”. Try the ticker symbol.
            </p>
          )}

          <button
            type="button"
            onClick={onCancel}
            className="mt-2 text-[11px] text-text-muted hover:text-text-primary"
          >
            Cancel
          </button>
        </>
      ) : (
        <>
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-text-primary">{picked.ticker}</p>
              <p className="truncate text-[11px] text-text-muted">{picked.name}</p>
              {pricing ? (
                <p className="flex items-center gap-1 text-[11px] text-text-muted">
                  <Loader2 size={11} className="animate-spin" /> checking today&apos;s price…
                </p>
              ) : /* `livePrice`, not `price` — a figure the user typed themselves is
                     not a quote, and calling it "per share today" would put words in
                     the market's mouth. */
              livePrice > 0 ? (
                <p className="text-[11px] text-text-muted">
                  <span className="font-medium text-text-secondary">
                    {formatCurrency(livePrice, { maxFractionDigits: 2 })}
                  </span>{" "}
                  per share today
                </p>
              ) : (
                <p className="text-[11px] text-status-warning">
                  Couldn&apos;t get a price for {picked.ticker}.{" "}
                  <button
                    type="button"
                    onClick={() => void fetchPrice(picked.ticker)}
                    className="font-medium underline hover:text-text-primary"
                  >
                    Try again
                  </button>{" "}
                  — or just tell us the numbers below.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setPicked(null);
                setAmount("");
                setTypedPrice("");
              }}
              className="rounded-lg p-1 text-text-muted hover:bg-surface"
              aria-label="Pick a different holding"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            {/* Both options, always live. This toggle used to disable "# of shares"
                whenever a price hadn't loaded, which took away the half of the
                control most people can answer off the top of their head — and did
                it exactly when the market data was busiest, with nothing on screen
                to explain why the button had stopped responding. A missing price is
                now something we ask for, not something we lock the user out over. */}
            <div
              role="tablist"
              aria-label="Enter as"
              className="flex rounded-full border border-border-strong bg-surface p-0.5 text-[11px] font-semibold"
            >
              {(["shares", "value"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => switchMode(m)}
                  className={`rounded-full px-3 py-1.5 ${
                    mode === m ? "bg-brand text-white" : "text-text-secondary"
                  }`}
                >
                  {m === "shares" ? "# of shares" : "$ value"}
                </button>
              ))}
            </div>
            {/* Only when the feed had nothing: a share count is unusable without a
                price, and one number from the user beats refusing the entry. */}
            {needsPrice && mode === "shares" && (
              <label className="block">
                <span className="mb-1 block text-[11px] text-text-secondary">Price per share</span>
                <span className="relative block">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-muted">
                    $
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    placeholder="0.00"
                    className={`${inputClass} w-32 pl-7`}
                    value={typedPrice}
                    onChange={(e) => setTypedPrice(e.target.value)}
                  />
                </span>
              </label>
            )}
            <label className="block">
              <span className="mb-1 block text-[11px] text-text-secondary">
                {mode === "shares" ? "Shares you own" : "What it's worth today"}
              </span>
              <span className="relative block">
                {mode === "value" && (
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-muted">
                    $
                  </span>
                )}
                <input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  placeholder="0"
                  autoFocus
                  className={`${inputClass} w-40 ${mode === "value" ? "pl-7" : ""}`}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </span>
            </label>
            <button
              type="button"
              disabled={!valid}
              onClick={() =>
                onAdd({
                  ticker: picked.ticker.toUpperCase(),
                  name: picked.name,
                  type: picked.type,
                  shares: mode === "shares" ? num : price > 0 ? num / price : undefined,
                  price: price || undefined,
                  value: Math.round(value * 100) / 100,
                })
              }
              className="rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
            >
              Add
            </button>
          </div>

          {/* Whichever way it was entered, show the other half — the current value
              is the number the recommender actually uses. */}
          {valid && price > 0 && (
            <p className="mt-1.5 text-[11px] text-text-muted">
              {mode === "shares" ? (
                <>
                  Worth about{" "}
                  <span className="font-medium text-text-secondary">{formatCurrency(value)}</span> at{" "}
                  {formatCurrency(price, { maxFractionDigits: 2 })} a share
                  {livePrice > 0 ? " today" : ""}.
                </>
              ) : (
                <>
                  That&apos;s about{" "}
                  <span className="font-medium text-text-secondary">
                    {(value / price).toLocaleString(undefined, { maximumFractionDigits: 4 })}
                  </span>{" "}
                  shares at {formatCurrency(price, { maxFractionDigits: 2 })} a share
                  {livePrice > 0 ? " today" : ""}.
                </>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}
