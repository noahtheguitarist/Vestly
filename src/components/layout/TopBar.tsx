"use client";

import { useMemo, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Bell, Search, User } from "lucide-react";
import { SECURITIES, safeToInvest, FINANCIAL_INTAKE } from "@/lib/mock-data";
import { formatCurrency } from "@/lib/format";
import Link from "next/link";

export function TopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const tradeActive = pathname?.startsWith("/trade") ?? false;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const { amount } = useMemo(() => safeToInvest(FINANCIAL_INTAKE), []);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return SECURITIES.filter(
      (s) => s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    ).slice(0, 6);
  }, [query]);

  function goToTicker(ticker: string) {
    setQuery("");
    setOpen(false);
    router.push(`/markets/${ticker}`);
  }

  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-surface/90 backdrop-blur px-4 py-3 md:px-6">
      <div className="relative flex-1 max-w-md">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
        />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          placeholder="Search tickers, funds, help topics…"
          className="w-full rounded-lg border border-border-strong bg-surface-raised py-2 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40"
        />
        {open && results.length > 0 && (
          <div className="absolute mt-1 w-full rounded-lg border border-border-strong bg-surface-raised shadow-lg overflow-hidden">
            {results.map((r) => (
              <button
                key={r.ticker}
                onMouseDown={() => goToTicker(r.ticker)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface"
              >
                <span>
                  <span className="font-medium">{r.ticker}</span>{" "}
                  <span className="text-text-muted">{r.name}</span>
                </span>
                <span className="text-text-secondary">{formatCurrency(r.price, { maxFractionDigits: 2 })}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mode toggle: long-term investing vs. day trading */}
      <div className="mx-auto hidden items-center rounded-full border border-border-strong bg-surface p-0.5 text-xs font-semibold sm:flex">
        <Link
          href="/dashboard"
          className={`rounded-full px-4 py-1.5 transition-colors ${
            !tradeActive ? "bg-accent-amber text-white" : "text-text-secondary hover:text-text-primary"
          }`}
        >
          Invest
        </Link>
        <Link
          href="/trade"
          className={`rounded-full px-4 py-1.5 transition-colors ${
            tradeActive ? "bg-accent-amber text-white" : "text-text-secondary hover:text-text-primary"
          }`}
        >
          Trade
        </Link>
      </div>

      <div className="ml-auto flex items-center gap-2 md:gap-3">
        <Link
          href="/finances"
          className="hidden sm:flex items-center gap-2 rounded-full border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium hover:bg-brand/5"
          title="Safe to invest this month"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-status-good" />
          Safe to invest: {formatCurrency(amount)}
        </Link>

        <button
          className="relative rounded-full p-2 text-text-secondary hover:bg-surface-raised"
          aria-label="Notifications"
        >
          <Bell size={18} />
        </button>

        <Link
          href="/profile"
          className="h-8 w-8 rounded-full bg-border-strong flex items-center justify-center text-text-secondary"
          aria-label="Profile"
        >
          <User size={16} />
        </Link>
      </div>
    </header>
  );
}
