"use client";

import { useCallback, useEffect, useState } from "react";
import { getSecurity } from "./mock-data";
import { recordContribution } from "./value-history";
import { markLocalChange } from "./auth/local-state";
import type { SecurityType } from "./types";

export interface PlanPick {
  ticker: string;
  name: string;
  type: SecurityType;
  allocationPct: number;
  price: number;
  why?: string;
}

export interface PortfolioHolding {
  ticker: string;
  name: string;
  type: SecurityType;
  shares: number;
  costBasis: number; // average $ per share paid
  lastPrice: number; // last known price, for valuation
  addedAt: string;
  whyRecommended?: string;
}

export interface PortfolioData {
  cash: number;
  holdings: PortfolioHolding[];
  /**
   * Profit and loss from long-term positions the user has already sold, all-time.
   *
   * Held separately because selling removes the evidence: once a holding is gone, so
   * is the cost basis that proved it made money, and a gain computed from what's
   * left would silently forget every closed position.
   */
  realized?: number;
}

const STORAGE_KEY = "ia-portfolio";

/** A brand-new portfolio is empty — no cash, no holdings — until the user funds it and
 *  invests. Nothing is shown as "yours" that you didn't put there. */
export function seedPortfolio(): PortfolioData {
  return { cash: 0, holdings: [], realized: 0 };
}

function load(): PortfolioData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PortfolioData;
      return { ...parsed, realized: parsed.realized ?? 0 };
    }
  } catch {
    // fall through to seed
  }
  return seedPortfolio();
}

// ---------------------------------------------------------------------------
// Gains
// ---------------------------------------------------------------------------

/** What the current holdings cost to buy. */
export function costBasisValue(data: PortfolioData): number {
  return data.holdings.reduce((sum, h) => sum + h.costBasis * h.shares, 0);
}

/**
 * Money made on the long-term sleeve, all-time: what open positions are up on what
 * they cost, plus whatever closed positions actually banked.
 *
 * Exact by construction, and independent of any record of deposits — which is the
 * point. Cash sitting uninvested contributes nothing either way, so funding the
 * account moves the balance without moving this number.
 */
export function longTermGain(data: PortfolioData): number {
  return holdingsValue(data) - costBasisValue(data) + (data.realized ?? 0);
}

// ---------------------------------------------------------------------------
// Pure valuation helpers (usable from anywhere, no hook)
// ---------------------------------------------------------------------------

/** Freshest price we have. lastPrice is seeded from sample data and updated to the
 *  live price whenever the holding is traded, so it stays consistent with what the
 *  user actually sees and pays on the security page. */
export function priceFor(h: PortfolioHolding): number {
  return h.lastPrice || getSecurity(h.ticker)?.price || h.costBasis;
}

export function holdingsValue(data: PortfolioData): number {
  return data.holdings.reduce((sum, h) => sum + priceFor(h) * h.shares, 0);
}

export function totalValue(data: PortfolioData): number {
  return holdingsValue(data) + data.cash;
}

export function allocationFrom(data: PortfolioData) {
  const buckets: Record<string, number> = {
    Stocks: 0,
    Bonds: 0,
    "Real Estate": 0,
    Cash: data.cash,
  };
  for (const h of data.holdings) {
    const value = priceFor(h) * h.shares;
    if (h.ticker === "VNQ") buckets["Real Estate"] += value;
    else if (h.type === "bond") buckets["Bonds"] += value;
    else buckets["Stocks"] += value;
  }
  const total = totalValue(data) || 1;
  return Object.entries(buckets)
    .filter(([, value]) => value > 0)
    .map(([label, value]) => ({ label, value, pct: (value / total) * 100 }));
}

export function topHoldingsFrom(data: PortfolioData, n = 5) {
  return [...data.holdings]
    .map((h) => ({ holding: h, value: priceFor(h) * h.shares }))
    .sort((a, b) => b.value - a.value)
    .slice(0, n);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface TradeInput {
  ticker: string;
  name: string;
  type: SecurityType;
  price: number;
  shares: number; // resolved share count (dollar orders are converted before calling)
}

/** Shared across every mount of the hook, so the quote request happens once. */
let lastPriceRefreshAt = 0;
const PRICE_REFRESH_MS = 60_000;

export function usePortfolio() {
  const [data, setData] = useState<PortfolioData>(seedPortfolio);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setData(load());
    setLoaded(true);
  }, []);

  const persist = useCallback((next: PortfolioData) => {
    setData(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      markLocalChange();
    } catch {
      // non-critical for a prototype
    }
  }, []);

  const buy = useCallback(
    (t: TradeInput) => {
      setData((prev) => {
        const cost = t.price * t.shares;
        const existing = prev.holdings.find((h) => h.ticker === t.ticker.toUpperCase());
        let holdings: PortfolioHolding[];
        if (existing) {
          const totalShares = existing.shares + t.shares;
          const newCost = (existing.costBasis * existing.shares + cost) / totalShares;
          holdings = prev.holdings.map((h) =>
            h.ticker === existing.ticker
              ? { ...h, shares: totalShares, costBasis: newCost, lastPrice: t.price }
              : h,
          );
        } else {
          holdings = [
            ...prev.holdings,
            {
              ticker: t.ticker.toUpperCase(),
              name: t.name,
              type: t.type,
              shares: t.shares,
              costBasis: t.price,
              lastPrice: t.price,
              addedAt: new Date().toISOString(),
            },
          ];
        }
        const next = { ...prev, cash: Math.max(0, prev.cash - cost), holdings };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          markLocalChange();
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [],
  );

  const sell = useCallback((ticker: string, price: number, shares: number) => {
    setData((prev) => {
      const existing = prev.holdings.find((h) => h.ticker === ticker.toUpperCase());
      if (!existing) return prev;
      const sellShares = Math.min(shares, existing.shares);
      const proceeds = price * sellShares;
      const remaining = existing.shares - sellShares;
      const holdings =
        remaining <= 0.00001
          ? prev.holdings.filter((h) => h.ticker !== existing.ticker)
          : prev.holdings.map((h) =>
              h.ticker === existing.ticker ? { ...h, shares: remaining, lastPrice: price } : h,
            );
      // Banked before the position disappears — see `PortfolioData.realized`.
      const next = {
        cash: prev.cash + proceeds,
        holdings,
        realized: (prev.realized ?? 0) + (price - existing.costBasis) * sellShares,
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        markLocalChange();
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    const fresh = seedPortfolio();
    persist(fresh);
  }, [persist]);

  // Fund the account and invest a recommended plan in one step (empty-state get-started flow).
  // The amount is booked as a contribution, not a gain — see `value-history.ts`.
  const investPlan = useCallback(
    (picks: PlanPick[], amount: number) => {
      recordContribution(amount);
      setData((prev) => {
        const bought: PortfolioHolding[] = picks
          .filter((p) => p.price > 0)
          .map((p) => {
            const dollars = (amount * p.allocationPct) / 100;
            return {
              ticker: p.ticker.toUpperCase(),
              name: p.name,
              type: p.type,
              shares: dollars / p.price,
              costBasis: p.price,
              lastPrice: p.price,
              addedAt: new Date().toISOString(),
              whyRecommended: p.why,
            };
          });

        // Merged into whatever is already held rather than replacing it. Overwriting
        // meant investing a plan silently deleted existing positions and any
        // uninvested cash, which then showed up on the dashboard as a loss of
        // exactly that size.
        const holdings = [...prev.holdings];
        for (const b of bought) {
          const at = holdings.findIndex((h) => h.ticker === b.ticker);
          if (at === -1) {
            holdings.push(b);
            continue;
          }
          const existing = holdings[at];
          const totalShares = existing.shares + b.shares;
          holdings[at] = {
            ...existing,
            shares: totalShares,
            costBasis:
              (existing.costBasis * existing.shares + b.costBasis * b.shares) / totalShares,
            lastPrice: b.lastPrice,
            whyRecommended: b.whyRecommended ?? existing.whyRecommended,
          };
        }

        const invested = bought.reduce((s, h) => s + h.costBasis * h.shares, 0);
        // Rounded to the cent: fractional-share maths otherwise leaves sub-picodollar
        // residue that reads as a real (if tiny) cash position everywhere downstream.
        const leftover = Math.round((prev.cash + Math.max(0, amount - invested)) * 100) / 100;
        const next = { ...prev, cash: leftover, holdings };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          markLocalChange();
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [],
  );

  /**
   * Marks holdings to market.
   *
   * Without this a position is valued at what it was bought for until the day it's
   * traded again, so the portfolio never moves and "money made" is permanently zero.
   * One batched quote request covers every ticker held.
   */
  const refreshPrices = useCallback(async (tickers: string[]) => {
    if (tickers.length === 0) return;
    try {
      const res = await fetch(`/api/market/quotes?tickers=${tickers.join(",")}`);
      if (!res.ok) return;
      const body = (await res.json()) as {
        quotes?: Record<string, { price?: number }>;
      };
      const quotes = body.quotes ?? {};
      setData((prev) => {
        let changed = false;
        const holdings = prev.holdings.map((h) => {
          const price = quotes[h.ticker.toUpperCase()]?.price;
          if (!price || Math.abs(price - h.lastPrice) < 0.005) return h;
          changed = true;
          return { ...h, lastPrice: price };
        });
        if (!changed) return prev;
        const next = { ...prev, holdings };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          markLocalChange();
        } catch {
          /* ignore */
        }
        return next;
      });
    } catch {
      // Stale prices are survivable; a crashed dashboard isn't.
    }
  }, []);

  // Add paper cash without buying anything (explore-first).
  const deposit = useCallback((amount: number) => {
    recordContribution(amount);
    setData((prev) => {
      const next = { ...prev, cash: prev.cash + amount };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        markLocalChange();
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Mark to market once the portfolio has hydrated. Throttled across the whole app:
  // four screens use this hook, and each one firing its own quote request would
  // spend the market-data budget four times over for one answer.
  useEffect(() => {
    if (!loaded || data.holdings.length === 0) return;
    if (Date.now() - lastPriceRefreshAt < PRICE_REFRESH_MS) return;
    lastPriceRefreshAt = Date.now();
    void refreshPrices(data.holdings.map((h) => h.ticker));
    // Keyed on the ticker list, not the holdings themselves: a price change must not
    // re-trigger the fetch that caused it.
  }, [loaded, data.holdings.map((h) => h.ticker).join(","), refreshPrices]); // eslint-disable-line react-hooks/exhaustive-deps

  const sharesOwned = useCallback(
    (ticker: string) => data.holdings.find((h) => h.ticker === ticker.toUpperCase())?.shares ?? 0,
    [data.holdings],
  );

  return { data, loaded, buy, sell, reset, sharesOwned, investPlan, deposit, refreshPrices };
}
