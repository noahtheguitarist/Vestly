"use client";

import { useCallback, useEffect, useState } from "react";
import { WATCHLIST_TICKERS } from "./mock-data";
import { markLocalChange } from "./auth/local-state";

const STORAGE_KEY = "ia-watchlist";

function readStorage(): string[] {
  if (typeof window === "undefined") return WATCHLIST_TICKERS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return WATCHLIST_TICKERS;
    return JSON.parse(raw);
  } catch {
    return WATCHLIST_TICKERS;
  }
}

export function useWatchlist() {
  const [tickers, setTickers] = useState<string[]>(WATCHLIST_TICKERS);

  useEffect(() => {
    setTickers(readStorage());
  }, []);

  const persist = useCallback((next: string[]) => {
    setTickers(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      markLocalChange();
    } catch {
      // non-critical for a prototype
    }
  }, []);

  const toggle = useCallback(
    (ticker: string) => {
      persist(
        tickers.includes(ticker)
          ? tickers.filter((t) => t !== ticker)
          : [...tickers, ticker],
      );
    },
    [tickers, persist],
  );

  const isWatched = useCallback((ticker: string) => tickers.includes(ticker), [tickers]);

  return { tickers, toggle, isWatched };
}
