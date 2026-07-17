"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { SECURITIES } from "@/lib/mock-data";
import { formatCompactNumber, formatCurrency, formatPct } from "@/lib/format";
import type { SecurityType } from "@/lib/types";
import { useAnnouncePage } from "@/lib/page-context";

type Tab = "stock" | "fund" | "bond";
const TABS: { key: Tab; label: string }[] = [
  { key: "stock", label: "Stocks" },
  { key: "fund", label: "Funds / ETFs" },
  { key: "bond", label: "Bonds" },
];

export default function MarketsPage() {
  useAnnouncePage("Markets");
  const [tab, setTab] = useState<Tab>("stock");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const byType = SECURITIES.filter((s) => s.type === tab);
    if (!query.trim()) return byType;
    const q = query.toLowerCase();
    return byType.filter(
      (s) => s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    );
  }, [tab, query]);

  const trending = useMemo(
    () =>
      [...filtered].sort((a, b) => Math.abs(b.changeDayPct) - Math.abs(a.changeDayPct)).slice(0, 8),
    [filtered],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Markets</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Research stocks, funds, and bonds — look around freely, nothing here commits you to
          anything.
        </p>
      </div>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by ticker or company/fund name…"
          className="w-full rounded-xl border border-border-strong bg-surface-raised py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
        />
      </div>

      <div role="tablist" className="inline-flex rounded-full border border-border-strong bg-surface p-0.5 text-sm">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-full px-4 py-1.5 font-medium transition-colors ${
              tab === t.key ? "bg-brand text-white" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!query && (
        <Card padded={false} className="overflow-hidden">
          <div className="border-b border-border px-4 py-3 md:px-5">
            <h2 className="text-sm font-semibold">Trending / most-viewed</h2>
          </div>
          <SecurityTable items={trending} type={tab} />
        </Card>
      )}

      {query && (
        <Card padded={false} className="overflow-hidden">
          <div className="border-b border-border px-4 py-3 md:px-5">
            <h2 className="text-sm font-semibold">
              {filtered.length} result{filtered.length === 1 ? "" : "s"}
            </h2>
          </div>
          <SecurityTable items={filtered} type={tab} />
        </Card>
      )}
    </div>
  );
}

function SecurityTable({ items, type }: { items: typeof SECURITIES; type: SecurityType }) {
  if (items.length === 0) {
    return <p className="px-5 py-8 text-center text-sm text-text-muted">No matches.</p>;
  }
  return (
    <div className="divide-y divide-border">
      {items.map((s) => (
        <Link
          key={s.ticker}
          href={`/markets/${s.ticker}`}
          className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface md:px-5"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-primary">{s.ticker}</p>
            <p className="truncate text-xs text-text-muted">{s.name}</p>
          </div>
          <div className="flex shrink-0 items-center gap-6 text-right">
            {type === "bond" ? (
              <div className="hidden text-xs text-text-secondary sm:block">
                Yield {formatPct(s.yieldPct ?? 0, { digits: 2 })}
              </div>
            ) : (
              <div className="hidden text-xs text-text-secondary sm:block">
                {s.marketCap ? `Cap ${formatCompactNumber(s.marketCap)}` : ""}
              </div>
            )}
            <span className="text-sm font-medium text-text-primary">
              {formatCurrency(s.price, { maxFractionDigits: 2 })}
            </span>
            <span className="w-24">
              <ChangeBadge dollarChange={s.changeDay} pctChange={s.changeDayPct} size="sm" />
            </span>
          </div>
        </Link>
      ))}
    </div>
  );
}
