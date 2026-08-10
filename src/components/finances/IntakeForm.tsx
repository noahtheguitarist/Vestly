"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ExistingHoldings } from "./ExistingHoldings";
import type { DebtItem, ExistingHolding, FinancialIntake } from "@/lib/types";

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-text-secondary">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-text-muted">{hint}</span>}
    </label>
  );
}

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-brand/40";

/**
 * A money input that renders 0 as an empty box with a "0" placeholder rather than
 * a typed-in zero. A pre-filled figure — any figure — reads as an expectation of
 * what the user should be earning or spending, so we show nothing until they say.
 */
function MoneyInput({
  value,
  onChange,
  prefix = "$",
}: {
  value: number;
  onChange: (n: number) => void;
  prefix?: string;
}) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-muted">
        {prefix}
      </span>
      <input
        type="number"
        min={0}
        inputMode="decimal"
        placeholder="0"
        className={`${inputClass} pl-7`}
        value={value === 0 ? "" : value}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      />
    </span>
  );
}

export function IntakeForm({
  value,
  onSubmit,
  submitLabel = "Save changes",
}: {
  value: FinancialIntake;
  onSubmit: (next: FinancialIntake) => void;
  submitLabel?: string;
}) {
  const [form, setForm] = useState<FinancialIntake>(value);

  function set<K extends keyof FinancialIntake>(key: K, val: FinancialIntake[K]) {
    setForm((f) => ({ ...f, [key]: val }));
  }

  /** Keeps the denormalized total in step with the list, so nothing downstream
   *  has to remember to re-derive it. */
  function setHoldings(next: ExistingHolding[]) {
    setForm((f) => ({
      ...f,
      existingHoldings: next,
      existingInvestmentsValue: next.reduce((s, h) => s + h.value, 0),
    }));
  }

  function updateDebt(id: string, patch: Partial<DebtItem>) {
    set(
      "debts",
      form.debts.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    );
  }

  function addDebt() {
    set("debts", [
      ...form.debts,
      { id: `debt-${Date.now()}`, type: "Other debt", balance: 0, apr: 0 },
    ]);
  }

  function removeDebt(id: string) {
    set("debts", form.debts.filter((d) => d.id !== id));
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(form);
      }}
      className="space-y-6"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Monthly income (after tax)">
          <MoneyInput value={form.monthlyIncome} onChange={(n) => set("monthlyIncome", n)} />
        </Field>
        <Field label="Fixed monthly expenses" hint="Rent/mortgage, utilities, insurance, minimum debt payments">
          <MoneyInput
            value={form.fixedMonthlyExpenses}
            onChange={(n) => set("fixedMonthlyExpenses", n)}
          />
        </Field>
        <Field label="Current savings / cash on hand">
          <MoneyInput value={form.currentSavings} onChange={(n) => set("currentSavings", n)} />
        </Field>
        <Field label="Emergency fund target" hint="Months of expenses to keep in cash before investing">
          <select
            className={inputClass}
            value={form.emergencyFundTargetMonths}
            onChange={(e) => set("emergencyFundTargetMonths", Number(e.target.value))}
          >
            {[3, 4, 5, 6].map((m) => (
              <option key={m} value={m}>
                {m} months
              </option>
            ))}
          </select>
        </Field>
        <Field label="Time horizon" hint="Years until you expect to need this money">
          <input
            type="number"
            min={1}
            max={50}
            className={inputClass}
            value={form.timeHorizonYears}
            onChange={(e) => set("timeHorizonYears", Number(e.target.value))}
          />
        </Field>
        <Field label="Income stability">
          <select
            className={inputClass}
            value={form.incomeStability}
            onChange={(e) => set("incomeStability", e.target.value as FinancialIntake["incomeStability"])}
          >
            <option value="unstable">Unstable / variable</option>
            <option value="somewhat stable">Somewhat stable</option>
            <option value="stable">Stable</option>
          </select>
        </Field>
        <Field label="Stated risk tolerance" hint="How you'd describe your comfort with volatility">
          <select
            className={inputClass}
            value={form.statedRiskTolerance}
            onChange={(e) => set("statedRiskTolerance", e.target.value as FinancialIntake["statedRiskTolerance"])}
          >
            <option value="low">Low — I don&apos;t want to see big swings</option>
            <option value="medium">Medium — some ups and downs are okay</option>
            <option value="high">High — I can ride out volatility for growth</option>
          </select>
        </Field>
      </div>

      <ExistingHoldings holdings={form.existingHoldings ?? []} onChange={setHoldings} />

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">Existing debt</span>
          <button
            type="button"
            onClick={addDebt}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
          >
            <Plus size={14} /> Add debt
          </button>
        </div>
        {form.debts.length === 0 && (
          <p className="text-xs text-text-muted">No debt on file. Nice.</p>
        )}
        <div className="space-y-2">
          {form.debts.map((d) => (
            <div key={d.id} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 rounded-lg border border-border-strong p-2.5">
              <input
                className={inputClass}
                value={d.type}
                onChange={(e) => updateDebt(d.id, { type: e.target.value })}
                placeholder="Type (e.g. credit card)"
              />
              <input
                type="number"
                min={0}
                className={`${inputClass} w-28`}
                value={d.balance}
                onChange={(e) => updateDebt(d.id, { balance: Number(e.target.value) })}
                placeholder="Balance"
              />
              <div className="flex w-24 items-center gap-1">
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  className={inputClass}
                  value={d.apr}
                  onChange={(e) => updateDebt(d.id, { apr: Number(e.target.value) })}
                />
                <span className="text-xs text-text-muted">% APR</span>
              </div>
              <button
                type="button"
                onClick={() => removeDebt(d.id)}
                className="rounded-lg p-2 text-text-muted hover:bg-status-critical/10 hover:text-status-critical"
                aria-label="Remove debt"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <button
        type="submit"
        className="w-full rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark sm:w-auto sm:px-6"
      >
        {submitLabel}
      </button>
    </form>
  );
}
