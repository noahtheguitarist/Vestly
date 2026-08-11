"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Bell, Search, User, Loader2 } from "lucide-react";
import { safeToInvest } from "@/lib/mock-data";
import { useIntake } from "@/lib/intake-store";
import { formatCurrency } from "@/lib/format";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import Link from "next/link";

interface SearchHit {
  ticker: string;
  name: string;
}

export function TopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { intake } = useIntake();

  // Two modes: the investing side of the app, and the day-trading side. "Overall"
  // used to be a third button, but it landed on the same dashboard as "Invest" —
  // the dashboard's own scope tabs are what actually switch those numbers.
  const onTrade = pathname?.startsWith("/trade") ?? false;
  const mode = onTrade ? "trade" : "invest";

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const { amount } = useMemo(() => safeToInvest(intake), [intake]);

  // Search the live US market rather than a hardcoded sample list.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      setHits([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      fetchWithTimeout(`/api/market/search?q=${encodeURIComponent(q)}`, {}, 12_000)
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled) setHits((d.results ?? []).slice(0, 7));
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  function goToTicker(ticker: string) {
    setQuery("");
    setOpen(false);
    router.push(`/markets/${ticker}`);
  }

  const MODES = [
    { id: "invest", label: "Invest", href: "/dashboard" },
    { id: "trade", label: "Trade", href: "/trade" },
  ] as const;

  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-surface/90 px-4 py-3 backdrop-blur md:px-6">
      <div className="relative max-w-md flex-1">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 140)}
          placeholder="Search any US stock, ETF or bond fund…"
          className="w-full rounded-lg border border-border-strong bg-surface-raised py-2 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40"
        />
        {open && query.trim().length > 0 && (
          <div className="absolute mt-1 w-full overflow-hidden rounded-lg border border-border-strong bg-surface-raised shadow-lg">
            {searching && hits.length === 0 && (
              <p className="flex items-center gap-2 px-3 py-2.5 text-sm text-text-muted">
                <Loader2 size={13} className="animate-spin" /> Searching the market…
              </p>
            )}
            {!searching && hits.length === 0 && (
              <p className="px-3 py-2.5 text-sm text-text-muted">No matches.</p>
            )}
            {hits.map((r) => (
              <button
                key={r.ticker}
                onMouseDown={() => goToTicker(r.ticker)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface"
              >
                <span className="min-w-0">
                  <span className="font-medium">{r.ticker}</span>{" "}
                  <span className="text-text-muted">{r.name}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Invest / Trade */}
      <div className="mx-auto hidden items-center rounded-full border border-border-strong bg-surface p-0.5 text-xs font-semibold sm:flex">
        {MODES.map((m) => (
          <Link
            key={m.id}
            href={m.href}
            className={`rounded-full px-4 py-1.5 transition-colors ${
              mode === m.id
                ? "bg-accent-amber text-white"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {m.label}
          </Link>
        ))}
      </div>

      <div className="ml-auto flex items-center gap-2 md:gap-3">
        <Link
          href="/finances"
          className="hidden items-center gap-2 rounded-full border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium hover:bg-brand/5 sm:flex"
          title="Safe to invest this month"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-status-good" />
          Safe to invest: {formatCurrency(amount)}
        </Link>

        <Link
          href="/profile"
          className="relative rounded-full p-2 text-text-secondary hover:bg-surface-raised"
          aria-label="Notification settings"
          title="Notification settings"
        >
          <Bell size={18} />
        </Link>

        <Link
          href="/profile"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-border-strong text-text-secondary"
          aria-label="Profile"
        >
          <User size={16} />
        </Link>
      </div>
    </header>
  );
}
