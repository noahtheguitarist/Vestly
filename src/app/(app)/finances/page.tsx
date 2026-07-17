"use client";

import { useState } from "react";
import { AlertTriangle, Pencil, ShieldCheck } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { CashFlowBar } from "@/components/finances/CashFlowBar";
import { IntakeForm } from "@/components/finances/IntakeForm";
import { useIntake } from "@/lib/intake-store";
import {
  CASH_UNINVESTED,
  PORTFOLIO_TOTAL_VALUE,
  emergencyFundTarget,
  safeToInvest,
} from "@/lib/mock-data";
import { formatCurrency, formatPct } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";

export default function FinancesPage() {
  useAnnouncePage("Finances");
  const { intake, update, loaded } = useIntake();
  const [editing, setEditing] = useState(false);

  const { amount: safeAmount, emergencyFundGap, hasHighInterestDebt, reasons } = safeToInvest(intake);
  const efTarget = emergencyFundTarget(intake);
  const efProgress = Math.min(100, (intake.currentSavings / efTarget) * 100);
  const highInterestDebts = intake.debts.filter((d) => d.apr >= 8);

  const remainderAfterExpenses = Math.max(
    0,
    intake.monthlyIncome - intake.fixedMonthlyExpenses - intake.monthlyAlreadyInvested - safeAmount,
  );

  const segments = [
    { label: "Fixed expenses", value: intake.fixedMonthlyExpenses, color: "var(--text-muted)" },
    { label: "Already invested", value: intake.monthlyAlreadyInvested, color: "var(--series-1)" },
    { label: "Safe to invest", value: safeAmount, color: "var(--status-good)" },
    { label: "Unallocated", value: remainderAfterExpenses, color: "var(--border-strong)" },
  ];

  if (!loaded) return null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Finances</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Your full money picture — not just what&apos;s invested, but what&apos;s available, saved,
          and owed.
        </p>
      </div>

      {(emergencyFundGap > 0 || hasHighInterestDebt) && (
        <Card className="border-status-warning/40 bg-status-warning/10">
          <div className="flex gap-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-status-warning" />
            <div>
              <p className="text-sm font-semibold text-text-primary">
                We&apos;re holding off on new investment recommendations
              </p>
              <ul className="mt-1 space-y-0.5 text-sm text-text-secondary">
                {reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-text-muted">
                This isn&apos;t a penalty — it&apos;s the math. A stable emergency fund and paying
                down high-interest debt protect you better than early market gains would.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Monthly cash flow summary */}
      <Card>
        <CardHeader
          title="Monthly cash flow"
          subtitle={`Based on ${formatCurrency(intake.monthlyIncome)}/mo income`}
        />
        <CashFlowBar segments={segments} total={intake.monthlyIncome} />
      </Card>

      {/* Investable cash this month */}
      <Card className="bg-brand/5 border-brand/20">
        <p className="text-xs font-medium uppercase tracking-wide text-brand">
          Investable cash this month
        </p>
        <p className="mt-1 text-2xl font-semibold text-text-primary">{formatCurrency(safeAmount)}</p>
        <p className="mt-1 text-xs text-text-secondary">
          Income minus fixed expenses, what you&apos;ve already committed to investing, and a
          buffer — recalculated live from the form below.
        </p>
      </Card>

      {/* Cumulative invested vs idle */}
      <Card>
        <CardHeader title="Invested vs. idle" subtitle="Money working for you vs. sitting uninvested" />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-text-muted">Invested</p>
            <p className="text-xl font-semibold text-text-primary">{formatCurrency(PORTFOLIO_TOTAL_VALUE - CASH_UNINVESTED)}</p>
          </div>
          <div>
            <p className="text-xs text-text-muted">Uninvested cash</p>
            <p className="text-xl font-semibold text-text-primary">{formatCurrency(CASH_UNINVESTED)}</p>
          </div>
        </div>
        {CASH_UNINVESTED > 200 && (
          <p className="mt-3 text-xs text-text-secondary">
            You have {formatCurrency(CASH_UNINVESTED)}{" "}
            sitting idle — no pressure, but idle cash doesn&apos;t grow. Worth a look when you have
            a minute.
          </p>
        )}
      </Card>

      {/* Emergency fund tracker */}
      <Card>
        <CardHeader
          title="Emergency fund"
          subtitle={`Target: ${intake.emergencyFundTargetMonths} months of expenses`}
          action={
            efProgress >= 100 ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-status-good">
                <ShieldCheck size={14} /> Fully funded
              </span>
            ) : undefined
          }
        />
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
          <div
            className="h-full rounded-full bg-brand transition-all"
            style={{ width: `${efProgress}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between text-xs text-text-secondary">
          <span>{formatCurrency(intake.currentSavings)} saved</span>
          <span>{formatCurrency(efTarget)} target</span>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          This is why your safe-to-invest number is what it is — we always fund this first.
        </p>
      </Card>

      {/* Debt snapshot */}
      <Card>
        <CardHeader title="Debt snapshot" />
        {intake.debts.length === 0 ? (
          <p className="text-sm text-text-secondary">No debt on file — one less thing to manage.</p>
        ) : (
          <div className="space-y-3">
            {intake.debts.map((d) => (
              <div key={d.id} className="flex items-center justify-between text-sm">
                <span className="text-text-secondary">{d.type}</span>
                <span className="text-text-primary">
                  {formatCurrency(d.balance)}{" "}
                  <span className={d.apr >= 8 ? "text-status-critical" : "text-text-muted"}>
                    ({formatPct(d.apr, { digits: 1 })} APR)
                  </span>
                </span>
              </div>
            ))}
            {highInterestDebts.length > 0 && (
              <p className="mt-2 rounded-lg bg-status-critical/10 p-2.5 text-xs text-status-critical">
                {highInterestDebts.map((d) => d.type).join(" and ")} at{" "}
                {highInterestDebts.map((d) => `${d.apr}%`).join("/")} APR is costing you more than
                the market has historically returned — paying it down is the higher-certainty move
                before investing more.
              </p>
            )}
          </div>
        )}
      </Card>

      {/* Edit intake form */}
      <Card>
        <CardHeader
          title="Your financial details"
          action={
            <button
              onClick={() => setEditing((e) => !e)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
            >
              <Pencil size={13} /> {editing ? "Cancel" : "Edit"}
            </button>
          }
        />
        {editing ? (
          <IntakeForm
            value={intake}
            onSubmit={(next) => {
              update(next);
              setEditing(false);
            }}
          />
        ) : (
          <p className="text-sm text-text-secondary">
            Update your income, expenses, savings, and debt here any time your situation changes —
            we recalculate your safe-to-invest number and risk position immediately.
          </p>
        )}
      </Card>
    </div>
  );
}
