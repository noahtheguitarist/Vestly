"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { ARTICLES, GLOSSARY } from "@/lib/learn-content";
import { useAnnouncePage } from "@/lib/page-context";

export default function LearnPage() {
  useAnnouncePage("Learn");
  const [query, setQuery] = useState("");
  const [openTerm, setOpenTerm] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!query.trim()) return GLOSSARY;
    const q = query.toLowerCase();
    return GLOSSARY.filter(
      (g) => g.term.toLowerCase().includes(q) || g.definition.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Learn</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Plain-language explanations for terms you&apos;ll see across the app — so we never have
          to over-explain basics inline.
        </p>
      </div>

      <Card>
        <CardHeader title="Articles" />
        <div className="space-y-4">
          {ARTICLES.map((a) => (
            <ArticleItem key={a.slug} article={a} />
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Glossary" />
        <div className="relative mb-3">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search terms…"
            className="w-full rounded-lg border border-border-strong bg-surface py-2 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
          />
        </div>
        <div className="divide-y divide-border">
          {filtered.map((g) => (
            <button
              key={g.term}
              onClick={() => setOpenTerm(openTerm === g.term ? null : g.term)}
              className="w-full py-3 text-left"
            >
              <p className="text-sm font-medium text-text-primary">{g.term}</p>
              {openTerm === g.term && (
                <p className="mt-1.5 text-sm text-text-secondary">{g.definition}</p>
              )}
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="py-4 text-sm text-text-muted">No matching terms.</p>
          )}
        </div>
      </Card>
    </div>
  );
}

function ArticleItem({ article }: { article: (typeof ARTICLES)[number] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-border-strong p-3.5">
      <button onClick={() => setOpen((o) => !o)} className="w-full text-left">
        <p className="text-sm font-semibold text-text-primary">{article.title}</p>
        <p className="mt-0.5 text-xs text-text-muted">{article.summary}</p>
      </button>
      {open && (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          {article.body.map((p, i) => (
            <p key={i} className="text-sm text-text-secondary leading-relaxed">
              {p}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
