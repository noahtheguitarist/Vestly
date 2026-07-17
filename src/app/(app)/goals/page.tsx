"use client";

import { Target, Plus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { GOALS } from "@/lib/mock-data";
import { formatCurrency, formatDate } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { openChatWithPrompt } from "@/lib/chat-bus";

export default function GoalsPage() {
  useAnnouncePage("Goals");

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">Goals</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Give your money a purpose — we frame recommendations and downturn reassurance around
            these, not just a generic time horizon.
          </p>
        </div>
        <button
          onClick={() =>
            openChatWithPrompt(
              "I'd like to set up a new financial goal. Can you help me think through the target amount and time horizon?",
            )
          }
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
        >
          <Plus size={14} /> New goal
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {GOALS.map((g) => {
          const pct = Math.min(100, (g.currentAmount / g.targetAmount) * 100);
          return (
            <Card key={g.id}>
              <div className="mb-2 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/10 text-brand">
                  <Target size={16} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-text-primary">{g.name}</p>
                  <p className="text-xs text-text-muted">{g.timeHorizonLabel} · by {formatDate(g.targetDate, { month: "short", year: "numeric" })}</p>
                </div>
              </div>

              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface">
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-xs">
                <span className="text-text-secondary">{formatCurrency(g.currentAmount)}</span>
                <span className="text-text-muted">of {formatCurrency(g.targetAmount)}</span>
              </div>
              <p className="mt-1 text-xs font-medium text-brand">{pct.toFixed(0)}% of the way there</p>

              {g.linkedHoldingTickers.length > 0 && (
                <p className="mt-2 text-[11px] text-text-muted">
                  Funded by: {g.linkedHoldingTickers.join(", ")}
                </p>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
