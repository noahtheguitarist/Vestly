"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Target, Plus, Trash2, Sparkles, X, TriangleAlert, Info } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { formatCurrency, formatDate } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import {
  useGoals,
  makeGoal,
  recommendedGoals,
  horizonLabel,
  goalProgress,
  progressNote,
  totalAllocated,
} from "@/lib/goals-store";
import { useIntake } from "@/lib/intake-store";
import { usePortfolio, totalValue } from "@/lib/portfolio-store";
import { useDayTradingBook } from "@/lib/trading/book";
import type { Goal } from "@/lib/types";

export default function GoalsPage() {
  useAnnouncePage("Goals");
  const { goals, loaded, add, remove, setAllocation } = useGoals();
  const { intake } = useIntake();
  const { data: portfolio } = usePortfolio();
  const { book } = useDayTradingBook();
  const [showForm, setShowForm] = useState(false);

  const recs = useMemo(() => recommendedGoals(intake, goals), [intake, goals]);

  // Everything the user actually owns — long-term holdings, uninvested cash, and
  // the day-trading account — because a goal is a claim on all of their money.
  const portfolioValue = totalValue(portfolio) + Math.max(0, book.equity) + book.sweptToCash;
  const progress = useMemo(() => goalProgress(goals, portfolioValue), [goals, portfolioValue]);
  const claimed = totalAllocated(goals);
  const overCommitted = claimed > 100;

  if (!loaded) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">Goals</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Give your money a purpose. Each goal is earmarked a share of your portfolio, so its
            progress bar moves with the real balance — and you can tell when a goal has{" "}
            <em>enough</em> rather than adding to it forever.
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
        >
          <Plus size={14} /> New goal
        </button>
      </div>

      {goals.length > 0 && (
        <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-text-primary">
              {formatCurrency(portfolioValue)} portfolio · {Math.round(claimed)}% earmarked
            </p>
            <p className="text-xs text-text-muted">
              {formatCurrency((portfolioValue * Math.max(0, 100 - claimed)) / 100)} not yet
              assigned to a goal
            </p>
          </div>
          {/* One bar showing every goal's slice, so the split is legible at a glance */}
          <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface">
            {progress.map((p, i) => (
              <div
                key={p.goal.id}
                className="h-full"
                style={{
                  width: `${Math.min(100, p.pct)}%`,
                  background: `var(--series-${(i % 5) + 1})`,
                }}
                title={`${p.goal.name} · ${Math.round(p.pct)}%`}
              />
            ))}
          </div>
          {overCommitted && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-status-warning">
              <TriangleAlert size={13} className="mt-0.5 shrink-0" />
              Your goals add up to {Math.round(claimed)}% of your portfolio — more than you have.
              Lower a slider until the total is 100% or less.
            </p>
          )}
          {portfolioValue === 0 && (
            <p className="mt-2 text-xs text-text-secondary">
              Nothing invested yet, so every goal reads $0.{" "}
              <Link href="/dashboard" className="text-brand hover:underline">
                Put your plan to work
              </Link>{" "}
              and these fill in.
            </p>
          )}
        </div>
      )}

      {/* My goals */}
      <div className="space-y-4">
        {progress.map((entry) => (
          <Card key={entry.goal.id}>
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/10 text-brand">
                  <Target size={16} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-text-primary">{entry.goal.name}</p>
                  <p className="text-xs text-text-muted">
                    {entry.goal.timeHorizonLabel} · by{" "}
                    {formatDate(entry.goal.targetDate, { month: "short", year: "numeric" })}
                  </p>
                </div>
              </div>
              <button
                onClick={() => remove(entry.goal.id)}
                className="rounded-lg p-1.5 text-text-muted hover:bg-status-critical/10 hover:text-status-critical"
                aria-label={`Remove ${entry.goal.name}`}
              >
                <Trash2 size={14} />
              </button>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${entry.progressPct}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs">
              <span className="text-text-secondary">
                <span className="font-semibold text-text-primary">
                  {formatCurrency(entry.allocated)}
                </span>{" "}
                allocated of {formatCurrency(entry.goal.targetAmount)}
              </span>
              <span className="font-medium text-brand">
                {entry.progressPct.toFixed(0)}% of the way there
              </span>
            </div>

            {/* The allocation control — the thing that makes progress mean something */}
            <div className="mt-4 rounded-xl border border-border-strong bg-surface p-3">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor={`alloc-${entry.goal.id}`}
                  className="text-[11px] font-medium uppercase tracking-wide text-text-muted"
                >
                  Share of portfolio for this goal
                </label>
                <span className="stat-num text-sm font-semibold text-text-primary">
                  {Math.round(entry.pct)}%
                </span>
              </div>
              <input
                id={`alloc-${entry.goal.id}`}
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(entry.pct)}
                onChange={(e) => setAllocation(entry.goal.id, Number(e.target.value))}
                className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border-strong [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-brand"
              />
              <p
                className={`mt-2 text-[11px] leading-relaxed ${
                  entry.remaining <= 0 ? "font-medium text-status-good" : "text-text-muted"
                }`}
              >
                {progressNote(entry)}
              </p>
            </div>
          </Card>
        ))}
        {goals.length === 0 && (
          <Card>
            <div className="py-6 text-center">
              <Target size={24} className="mx-auto mb-2 text-text-muted opacity-50" />
              <p className="text-sm text-text-secondary">
                No goals yet — and we haven&apos;t invented any for you.
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-text-muted">
                Add what you&apos;re actually saving for and we&apos;ll earmark a share of your
                portfolio to it, then track it against the real balance.
              </p>
              <button
                onClick={() => setShowForm(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
              >
                <Plus size={14} /> Add your first goal
              </button>
            </div>
          </Card>
        )}
      </div>

      {/* Recommended by Vestly */}
      {recs.length > 0 && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Sparkles size={16} className="text-accent-amber" />
            <h2 className="text-sm font-semibold text-text-primary">Suggested from your answers</h2>
          </div>
          <div className="space-y-3">
            {recs.map((r) => (
              <div
                key={r.name}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-amber/25 bg-accent-amber-soft/40 p-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-primary">
                    {r.name} · {formatCurrency(r.targetAmount)}
                    <span className="ml-2 font-normal text-text-muted">{horizonLabel(r.years)}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-text-secondary">{r.reason}</p>
                </div>
                <button
                  onClick={() => add(makeGoal(r.name, r.targetAmount, r.years, r.allocationPct))}
                  className="shrink-0 rounded-full bg-accent-amber px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  Add this goal
                </button>
              </div>
            ))}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-[11px] text-text-muted">
            <Info size={12} className="mt-0.5 shrink-0" />
            Suggestions only — nothing is added to your goals until you press the button.
          </p>
        </div>
      )}

      {showForm && (
        <GoalForm
          onClose={() => setShowForm(false)}
          suggestedPct={Math.max(0, Math.min(100, 100 - claimed))}
          onCreate={(g) => {
            add(g);
            setShowForm(false);
          }}
        />
      )}
    </div>
  );
}

function GoalForm({
  onClose,
  onCreate,
  suggestedPct,
}: {
  onClose: () => void;
  onCreate: (g: Goal) => void;
  suggestedPct: number;
}) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [years, setYears] = useState("5");
  const [pct, setPct] = useState(String(Math.round(suggestedPct)));

  const valid = name.trim() && Number(amount) > 0 && Number(years) > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-t-2xl border border-border-strong bg-surface-raised p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="New goal"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-text-primary">New goal</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-text-muted hover:bg-surface"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3">
          <Field label="What are you saving for?">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. New car, wedding, travel fund"
              className={inputClass}
              autoFocus
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Target amount">
              <input
                type="number"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="10000"
                className={inputClass}
              />
            </Field>
            <Field label="Years to reach it">
              <input
                type="number"
                min={1}
                max={50}
                value={years}
                onChange={(e) => setYears(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Share of your portfolio to earmark for it">
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                value={Number(pct) || 0}
                onChange={(e) => setPct(e.target.value)}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-border-strong [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-brand"
              />
              <span className="w-12 text-right text-sm font-semibold tabular-nums text-text-primary">
                {Number(pct) || 0}%
              </span>
            </div>
            <span className="mt-1 block text-[11px] text-text-muted">
              {Math.round(suggestedPct)}% of your portfolio isn&apos;t assigned to anything yet.
            </span>
          </Field>
        </div>
        <button
          disabled={!valid}
          onClick={() =>
            onCreate(makeGoal(name.trim(), Number(amount), Number(years), Number(pct) || 0))
          }
          className="mt-4 w-full rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
        >
          Create goal
        </button>
      </div>
    </div>
  );
}

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-brand/40";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-text-secondary">{label}</span>
      {children}
    </label>
  );
}
