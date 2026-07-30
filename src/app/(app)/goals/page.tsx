"use client";

import { useMemo, useState } from "react";
import { Target, Plus, Trash2, Sparkles, X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { formatCurrency, formatDate } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";
import { useGoals, makeGoal, recommendedGoals, horizonLabel } from "@/lib/goals-store";
import { useIntake } from "@/lib/intake-store";
import { usePortfolio, totalValue } from "@/lib/portfolio-store";
import type { Goal } from "@/lib/types";

export default function GoalsPage() {
  useAnnouncePage("Goals");
  const { goals, loaded, add, remove } = useGoals();
  const { intake } = useIntake();
  const { data: portfolio } = usePortfolio();
  const [showForm, setShowForm] = useState(false);

  const recs = useMemo(() => recommendedGoals(intake, goals), [intake, goals]);

  // Real allocation: split the actual portfolio value across goals, weighted by target size.
  const portfolioValue = totalValue(portfolio);
  const sumTargets = goals.reduce((s, g) => s + g.targetAmount, 0);
  const allocatedFor = (g: Goal) =>
    sumTargets > 0 ? Math.min(g.targetAmount, (portfolioValue * g.targetAmount) / sumTargets) : 0;
  const totalAllocated = goals.reduce((s, g) => s + allocatedFor(g), 0);

  if (!loaded) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">Goals</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Give your money a purpose. We frame recommendations and downturn reassurance around these —
            and they help you know when you have <em>enough</em>, so you don&apos;t dump in more than you should.
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark"
        >
          <Plus size={14} /> New goal
        </button>
      </div>

      {/* Allocation summary — how the real portfolio is split across goals */}
      {goals.length > 0 && (
        <div className="rounded-2xl border border-border-strong bg-surface-raised p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-text-primary">
              Your {formatCurrency(portfolioValue)} portfolio, allocated across goals
            </p>
            <p className="text-xs text-text-muted">
              {formatCurrency(totalAllocated)} earmarked · {formatCurrency(Math.max(0, portfolioValue - totalAllocated))} unallocated
            </p>
          </div>
          <p className="mt-1 text-xs text-text-secondary">
            {portfolioValue > 0
              ? "Each goal's progress is its share of your actual holdings, weighted by target size — so it moves as your portfolio does."
              : "Once you invest, your portfolio is split across these goals automatically."}
          </p>
        </div>
      )}

      {/* My goals */}
      <div className="grid gap-4 sm:grid-cols-2">
        {goals.map((g) => {
          const allocated = allocatedFor(g);
          const pct = g.targetAmount > 0 ? Math.min(100, (allocated / g.targetAmount) * 100) : 0;
          return (
            <Card key={g.id}>
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/10 text-brand">
                    <Target size={16} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{g.name}</p>
                    <p className="text-xs text-text-muted">
                      {g.timeHorizonLabel} · by {formatDate(g.targetDate, { month: "short", year: "numeric" })}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => remove(g.id)}
                  className="rounded-lg p-1.5 text-text-muted hover:bg-status-critical/10 hover:text-status-critical"
                  aria-label={`Remove ${g.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface">
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-xs">
                <span className="text-text-secondary">{formatCurrency(allocated)} allocated</span>
                <span className="text-text-muted">of {formatCurrency(g.targetAmount)}</span>
              </div>
              <p className="mt-1 text-xs font-medium text-brand">{pct.toFixed(0)}% of the way there</p>
            </Card>
          );
        })}
        {goals.length === 0 && (
          <p className="col-span-full py-6 text-center text-sm text-text-muted">
            No goals yet — add one above, or pick a Vestly suggestion below.
          </p>
        )}
      </div>

      {/* Recommended by Vestly */}
      {recs.length > 0 && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Sparkles size={16} className="text-accent-amber" />
            <h2 className="text-sm font-semibold text-text-primary">Recommended by Vestly</h2>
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
                  onClick={() => add(makeGoal(r.name, r.targetAmount, r.years, r.currentAmount))}
                  className="shrink-0 rounded-full bg-accent-amber px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  Add this goal
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {showForm && (
        <GoalForm
          onClose={() => setShowForm(false)}
          onCreate={(g) => {
            add(g);
            setShowForm(false);
          }}
        />
      )}
    </div>
  );
}

function GoalForm({ onClose, onCreate }: { onClose: () => void; onCreate: (g: Goal) => void }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [years, setYears] = useState("5");
  const [current, setCurrent] = useState("");

  const valid = name.trim() && Number(amount) > 0 && Number(years) > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-t-2xl border border-border-strong bg-surface-raised p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-text-primary">New goal</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-text-muted hover:bg-surface" aria-label="Close">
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
              <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10000" className={inputClass} />
            </Field>
            <Field label="Years to reach it">
              <input type="number" min={1} max={50} value={years} onChange={(e) => setYears(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Already saved (optional)">
            <input type="number" min={0} value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="0" className={inputClass} />
          </Field>
        </div>
        <button
          disabled={!valid}
          onClick={() => onCreate(makeGoal(name.trim(), Number(amount), Number(years), Number(current) || 0))}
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
