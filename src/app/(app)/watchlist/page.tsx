"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ChangeBadge } from "@/components/ui/ChangeBadge";
import { getSecurity } from "@/lib/mock-data";
import { formatCurrency } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { useWatchlist } from "@/lib/watchlist-store";

export default function WatchlistPage() {
  useAnnouncePage("Watchlist");
  const { tickers, toggle } = useWatchlist();
  const securities = tickers.map((t) => getSecurity(t)).filter((s): s is NonNullable<typeof s> => Boolean(s));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Watchlist</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Research without commitment — save tickers here and revisit them whenever you like. No
          position required.
        </p>
      </div>

      {securities.length === 0 ? (
        <Card className="text-center">
          <Star size={28} className="mx-auto mb-2 text-text-muted" />
          <p className="text-sm font-medium text-text-primary">Nothing saved yet</p>
          <p className="mt-1 text-sm text-text-secondary">
            Browse <Link href="/markets" className="text-brand hover:underline">Markets</Link> and
            tap &quot;Add to watchlist&quot; on anything you want to keep an eye on.
          </p>
        </Card>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div className="divide-y divide-border">
            {securities.map((s) => (
              <div key={s.ticker} className="flex items-center justify-between gap-3 px-4 py-3.5 md:px-5">
                <Link href={`/markets/${s.ticker}`} className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-text-primary">{s.ticker}</p>
                  <p className="truncate text-xs text-text-muted">{s.name}</p>
                </Link>
                <span className="text-sm font-medium text-text-primary">
                  {formatCurrency(s.price, { maxFractionDigits: 2 })}
                </span>
                <span className="w-24">
                  <ChangeBadge dollarChange={s.changeDay} pctChange={s.changeDayPct} size="sm" />
                </span>
                <button
                  onClick={() => toggle(s.ticker)}
                  className="rounded-full p-1.5 text-brand hover:bg-brand/10"
                  aria-label={`Remove ${s.ticker} from watchlist`}
                >
                  <Star size={16} fill="currentColor" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
