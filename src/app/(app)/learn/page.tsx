"use client";

import { useMemo, useState } from "react";
import { Search, ChevronDown } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { LearnChat } from "@/components/learn/LearnChat";
import { ARTICLES, GLOSSARY } from "@/lib/learn-content";
import { useAnnouncePage } from "@/lib/page-context";

export default function LearnPage() {
  useAnnouncePage("Learn");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("All");
  const [openTerm, setOpenTerm] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    GLOSSARY.forEach((g) => g.category && set.add(g.category));
    return ["All", ...Array.from(set).sort()];
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOSSARY.filter((g) => {
      const matchesCat = category === "All" || g.category === category;
      const matchesQuery =
        !q || g.term.toLowerCase().includes(q) || g.definition.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [query, category]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Learn</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Ask the assistant anything, or search the terms database — investing should feel
          understandable, not intimidating.
        </p>
      </div>

      {/* Centerpiece: main AI chat */}
      <LearnChat />

      {/* Searchable terms database */}
      <Card>
        <CardHeader
          title="Terms database"
          subtitle={`${GLOSSARY.length} plain-language definitions — search or filter by topic`}
        />
        <div className="relative mb-3">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a term or a concept…"
            className="w-full rounded-lg border border-border-strong bg-surface py-2 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
          />
        </div>

        <div className="mb-1 flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                category === c
                  ? "bg-brand text-white"
                  : "border border-border-strong text-text-secondary hover:text-text-primary"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="divide-y divide-border">
          {filtered.map((g) => {
            const open = openTerm === g.term;
            return (
              <button
                key={g.term}
                onClick={() => setOpenTerm(open ? null : g.term)}
                className="w-full py-3 text-left"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-text-primary">{g.term}</span>
                  <ChevronDown
                    size={15}
                    className={`shrink-0 text-text-muted transition-transform ${open ? "rotate-180" : ""}`}
                  />
                </div>
                {open && <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">{g.definition}</p>}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="py-6 text-center text-sm text-text-muted">
              No terms match — try asking the assistant above instead.
            </p>
          )}
        </div>
      </Card>

      {/* Articles */}
      <Card>
        <CardHeader title="Guides" subtitle="Short reads on the ideas that matter most" />
        <div className="space-y-3">
          {ARTICLES.map((a) => (
            <ArticleItem key={a.slug} article={a} />
          ))}
        </div>
      </Card>
    </div>
  );
}

function ArticleItem({ article }: { article: (typeof ARTICLES)[number] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-border-strong p-3.5">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-start justify-between gap-3 text-left">
        <span>
          <span className="block text-sm font-semibold text-text-primary">{article.title}</span>
          <span className="mt-0.5 block text-xs text-text-muted">{article.summary}</span>
        </span>
        <ChevronDown size={16} className={`mt-0.5 shrink-0 text-text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          {article.body.map((p, i) => (
            <p key={i} className="text-sm leading-relaxed text-text-secondary">
              {p}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
