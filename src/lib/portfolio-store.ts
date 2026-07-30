"use client";

import { useCallback, useEffect, useState } from "react";
import { getSecurity } from "./mock-data";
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
}

const STORAGE_KEY = "ia-portfolio";

/** A brand-new portfolio is empty — no cash, no holdings — until the user funds it and
 *  invests. Nothing is shown as "yours" that you didn't put there. */
export function seedPortfolio(): PortfolioData {
  return { cash: 0, holdings: [] };
}

function load(): PortfolioData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as PortfolioData;
  } catch {
    // fall through to seed
  }
  return seedPortfolio();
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
        const next = { cash: Math.max(0, prev.cash - cost), holdings };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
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
      const next = { cash: prev.cash + proceeds, holdings };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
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
  const investPlan = useCallback(
    (picks: PlanPick[], amount: number) => {
      const holdings: PortfolioHolding[] = picks
        .filter((p) => p.price > 0)
        .map((p) => {
          const dollars = (amount * p.allocationPct) / 100;
          return {
            ticker: p.ticker,
            name: p.name,
            type: p.type,
            shares: dollars / p.price,
            costBasis: p.price,
            lastPrice: p.price,
            addedAt: new Date().toISOString(),
            whyRecommended: p.why,
          };
        });
      const invested = holdings.reduce((s, h) => s + h.costBasis * h.shares, 0);
      persist({ cash: Math.max(0, amount - invested), holdings });
    },
    [persist],
  );

  // Add paper cash without buying anything (explore-first).
  const deposit = useCallback((amount: number) => {
    setData((prev) => {
      const next = { ...prev, cash: prev.cash + amount };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const sharesOwned = useCallback(
    (ticker: string) => data.holdings.find((h) => h.ticker === ticker.toUpperCase())?.shares ?? 0,
    [data.holdings],
  );

  return { data, loaded, buy, sell, reset, sharesOwned, investPlan, deposit };
}
