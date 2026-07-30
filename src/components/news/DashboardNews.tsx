"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Newspaper } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { usePortfolio, topHoldingsFrom } from "@/lib/portfolio-store";
import { NewsReader } from "@/components/news/NewsReader";
import { formatDate } from "@/lib/format";
import type { NewsItem } from "@/lib/types";

export function DashboardNews() {
  const { data, loaded } = usePortfolio();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<NewsItem | null>(null);

  const tickerKey = useMemo(
    () => topHoldingsFrom(data, 4).map((h) => h.holding.ticker).join(","),
    [data],
  );

  useEffect(() => {
    if (!loaded) return;
    const tickers = tickerKey ? tickerKey.split(",") : [];
    if (tickers.length === 0) {
      setItems([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all(
      tickers.map((t) =>
        fetch(`/api/market/news?ticker=${encodeURIComponent(t)}`)
          .then((r) => r.json())
          .then((d) => (d.news ?? []) as NewsItem[])
          .catch(() => [] as NewsItem[]),
      ),
    )
      .then((results) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const deduped = results
          .flat()
          .filter((n) => {
            if (!n?.headline || seen.has(n.headline)) return false;
            seen.add(n.headline);
            return true;
          })
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setItems(deduped.slice(0, 6));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loaded, tickerKey]);

  return (
    <Card>
      <CardHeader title="News about your holdings" subtitle="Tap any story for a plain-language breakdown" />

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-surface" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-center gap-2 py-6 text-sm text-text-muted">
          <Newspaper size={16} />
          No recent news for your holdings right now.
        </div>
      ) : (
        <div className="divide-y divide-border">
          {items.map((n) => (
            <button
              key={n.id}
              onClick={() => setActive(n)}
              className="flex w-full items-center gap-3 py-3 text-left -mx-2 rounded-lg px-2 transition-colors hover:bg-surface"
            >
              <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-bold uppercase text-brand">
                {n.ticker}
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-medium text-text-primary">{n.headline}</span>
                <span className="mt-0.5 block text-[11px] text-text-muted">
                  {n.source} · {formatDate(n.date, { month: "short", day: "numeric" })}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-text-muted" />
            </button>
          ))}
        </div>
      )}

      {active && <NewsReader item={active} onClose={() => setActive(null)} />}
    </Card>
  );
}
