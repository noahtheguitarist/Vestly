"use client";

import { useEffect, useState } from "react";
import { X, Clock, HelpCircle, TrendingUp, ExternalLink, Sparkles, Loader2, FileText } from "lucide-react";
import { formatDate } from "@/lib/format";
import type { NewsItem } from "@/lib/types";

interface Analysis {
  whatHappened: string;
  why: string;
  impact: string;
}

export function NewsReader({ item, onClose }: { item: NewsItem; onClose: () => void }) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [aiSource, setAiSource] = useState<"ai" | "basic">("basic");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch("/api/news/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ticker: item.ticker,
        headline: item.headline,
        summary: item.summary,
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) {
          setAnalysis(d.analysis ?? null);
          setAiSource(d.source === "ai" ? "ai" : "basic");
        }
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [item]);

  return (
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto bg-black/60 p-0 sm:p-6" onClick={onClose}>
      <article
        className="h-fit min-h-full w-full max-w-2xl border-x border-border-strong bg-surface-raised p-5 shadow-2xl sm:min-h-0 sm:rounded-2xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <span className="rounded-full bg-brand/10 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-brand">
            {item.ticker}
          </span>
          <button onClick={onClose} className="rounded-lg p-1 text-text-muted hover:bg-surface" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <h1 className="text-2xl font-semibold leading-snug text-text-primary" style={{ textWrap: "balance" }}>
          {item.headline}
        </h1>
        <div className="mt-2 flex items-center gap-2 text-xs text-text-muted">
          <Clock size={13} />
          <span>{formatDate(item.date, { month: "long", day: "numeric", year: "numeric" })}</span>
          <span>·</span>
          <span>{item.source}</span>
        </div>

        {/* In brief */}
        {item.summary && (
          <div className="mt-5 rounded-xl border-l-4 border-brand bg-brand/5 p-4">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-brand">In brief</p>
            <p className="text-sm leading-relaxed text-text-secondary">{item.summary}</p>
          </div>
        )}

        {/* AI breakdown */}
        <div className="mt-6">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles size={15} className="text-accent-amber" />
            <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {aiSource === "ai" ? "Vestly's plain-language breakdown" : "What this means"}
            </span>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-text-muted">
              <Loader2 size={16} className="animate-spin" /> Reading the story…
            </div>
          ) : analysis ? (
            <div className="space-y-5">
              <Section icon={<FileText size={16} />} title="What happened" body={analysis.whatHappened} />
              <Section icon={<HelpCircle size={16} />} title="Why it matters" body={analysis.why} />
              <Section
                icon={<TrendingUp size={16} />}
                title={`How it might affect ${item.ticker}`}
                body={analysis.impact}
              />
            </div>
          ) : (
            <p className="text-sm text-text-muted">Couldn&apos;t load a breakdown for this story.</p>
          )}
        </div>

        {/* Sources */}
        {item.url && (
          <div className="mt-7 border-t border-border pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">Read the full story</p>
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-3.5 py-2 text-xs font-semibold text-text-secondary hover:border-brand hover:text-brand"
            >
              {item.source} <ExternalLink size={13} />
            </a>
          </div>
        )}

        <p className="mt-6 text-[11px] leading-relaxed text-text-muted">
          This breakdown is for context and education, not financial advice. It may summarize or
          interpret the linked reporting — always check the original source for the full details.
        </p>
      </article>
    </div>
  );
}

function Section({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-text-secondary">
        {icon}
      </div>
      <div>
        <p className="text-sm font-semibold text-text-primary">{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-text-secondary">{body}</p>
      </div>
    </div>
  );
}
