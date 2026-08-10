"use client";

import { useState } from "react";
import { AlertTriangle, Pencil, ShieldCheck } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { CashFlowBar } from "@/components/finances/CashFlowBar";
import { IntakeForm } from "@/components/finances/IntakeForm";
import { useIntake } from "@/lib/intake-store";
import { usePortfolio, holdingsValue } from "@/lib/portfolio-store";
import { useDayTradingBook } from "@/lib/trading/book";
import { emergencyFundTarget, safeToInvest } from "@/lib/mock-data";
import { formatCurrency, formatPct } from "@/lib/format";
import { useAnnouncePage } from "@/lib/page-context";

export default function FinancesPage() {
  useAnnouncePage("Finances");
  const { intake, update, loaded } = useIntake();
  const { data: portfolio, loaded: portfolioLoaded } = usePortfolio();
  const { book } = useDayTradingBook();
  const [editing, setEditing] = useState(false);

  // The real money picture, not a sample one: long-term holdings plus the capital
  // the day-trading bot is actually holding, against the cash sitting idle in both.
  const investedValue = holdingsValue(portfolio) + Math.max(0, book.equity);
  const idleCash = portfolio.cash + book.sweptToCash;

  const {
    amount: safeAmount,
    toEmergencyFund,
    splitNote,
    emergencyFundGap,
    hasHighInterestDebt,
    reasons,
  } = safeToInvest(intake);
  const efTarget = emergencyFundTarget(intake);
  const efProgress = Math.min(100, (intake.currentSavings / efTarget) * 100);
  const highInterestDebts = intake.debts.filter((d) => d.apr >= 8);

  const remainderAfterExpenses = Math.max(
    0,
    intake.monthlyIncome - intake.fixedMonthlyExpenses - safeAmount - toEmergencyFund,
  );

  const segments = [
    { label: "Fixed expenses", value: intake.fixedMonthlyExpenses, color: "var(--text-muted)" },
    // Only shown while the cushion is still being built, so the bar doesn't carry
    // an empty segment for everyone who has finished it.
    ...(toEmergencyFund > 0
      ? [{ label: "To emergency fund", value: toEmergencyFund, color: "var(--accent-amber)" }]
      : []),
    { label: "Safe to invest", value: safeAmount, color: "var(--status-good)" },
    { label: "Unallocated", value: remainderAfterExpenses, color: "var(--border-strong)" },
  ];

  if (!loaded || !portfolioLoaded) return null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Finances</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Your full money picture — not just what&apos;s invested, but what&apos;s available, saved,
          and owed.
        </p>
      </div>

      {/* Debt is the only thing that stops investing outright. An unfinished
          cushion splits the money instead, so it gets a note rather than a
          warning — being told to invest nothing over a $16 shortfall was the
          behaviour this replaced. */}
      {hasHighInterestDebt && (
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
                This isn&apos;t a penalty — it&apos;s the math. Clearing debt at that rate beats
                what the market is expected to return, so it comes first.
              </p>
            </div>
          </div>
        </Card>
      )}

      {!hasHighInterestDebt && emergencyFundGap > 0 && splitNote && (
        <Card className="border-brand/25 bg-brand/5">
          <div className="flex gap-3">
            <ShieldCheck size={18} className="mt-0.5 shrink-0 text-brand" />
            <div>
              <p className="text-sm font-semibold text-text-primary">
                Building your cushion and investing at the same time
              </p>
              <p className="mt-1 text-sm leading-relaxed text-text-secondary">{splitNote}</p>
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
          Income minus fixed expenses, with a buffer left spare — recalculated live from the form
          below.
        </p>
      </Card>

      {/* Cumulative invested vs idle */}
      <Card>
        <CardHeader title="Invested vs. idle" subtitle="Money working for you vs. sitting uninvested" />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-text-muted">Invested</p>
            <p className="text-xl font-semibold text-text-primary">{formatCurrency(investedValue)}</p>
          </div>
          <div>
            <p className="text-xs text-text-muted">Uninvested cash</p>
            <p className="text-xl font-semibold text-text-primary">{formatCurrency(idleCash)}</p>
          </div>
        </div>
        {investedValue === 0 && idleCash === 0 ? (
          <p className="mt-3 text-xs text-text-secondary">
            Nothing invested yet — this fills in from your actual holdings once you put money to
            work.
          </p>
        ) : (
          idleCash > 200 && (
            <p className="mt-3 text-xs text-text-secondary">
              You have {formatCurrency(idleCash)} sitting idle — no pressure, but idle cash
              doesn&apos;t grow. Worth a look when you have a minute.
            </p>
          )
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
          {efProgress >= 100
            ? "Fully funded, so everything spare each month is free to invest."
            : "While this is short, most of each month's spare cash tops it up and the rest is invested — you don't have to finish it before starting."}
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
