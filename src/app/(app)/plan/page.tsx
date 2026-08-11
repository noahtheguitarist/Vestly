"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Minus,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { HelpTip } from "@/components/ui/HelpTip";
import { formatCurrency, formatDate } from "@/lib/format";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { useAnnouncePage } from "@/lib/page-context";
import { useProfile } from "@/lib/profile-store";
import { useIntake } from "@/lib/intake-store";
import { usePortfolio, holdingsValue, priceFor, type PlanPick } from "@/lib/portfolio-store";
import { safeToInvest } from "@/lib/mock-data";
import { splitAllocation } from "@/lib/trading/allocation";
import { GLOSSARY } from "@/lib/projections";
import { syncToAccount } from "@/lib/auth/local-state";
import type { PlanAction, PlanReview } from "@/app/api/plan/review/route";

const LAST_REVIEW_KEY = "ia-plan-last-review";

export default function PlanPage() {
  useAnnouncePage("Your plan");

  const { data: portfolio, investPlan } = usePortfolio();
  const { profile } = useProfile();
  const { intake } = useIntake();

  const [review, setReview] = useState<PlanReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [applied, setApplied] = useState(false);
  const [lastReviewed, setLastReviewed] = useState<string | null>(null);

  const invested = holdingsValue(portfolio);
  const monthly = useMemo(() => {
    const { amount } = safeToInvest(intake);
    return splitAllocation(amount, profile.riskScore).longTerm;
  }, [intake, profile.riskScore]);

  useEffect(() => {
    try {
      setLastReviewed(localStorage.getItem(LAST_REVIEW_KEY));
    } catch {
      /* ignore */
    }
  }, []);

  const runReview = useCallback(async () => {
    setLoading(true);
    try {
      // Bounded: an unbounded fetch against a starved instance never settles, which
      // left this screen spinning "Screening the market against your plan…" forever.
      const res = await fetchWithTimeout("/api/plan/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdings: portfolio.holdings.map((h) => ({
            ticker: h.ticker,
            name: h.name,
            type: h.type,
            shares: h.shares,
            costBasis: h.costBasis,
            lastPrice: priceFor(h),
          })),
          cash: portfolio.cash,
          risk: profile.riskScore,
          horizonYears: intake.timeHorizonYears,
          monthlyAmount: monthly,
          // The same financial picture onboarding screened against. Without it the
          // review re-derived a target from risk and horizon alone and promptly
          // told the user to sell the holdings it had recommended an hour earlier
          // — because it didn't know about the investments they hold elsewhere.
          incomeStability: intake.incomeStability,
          cushionRatio:
            intake.fixedMonthlyExpenses > 0
              ? intake.currentSavings /
                (intake.fixedMonthlyExpenses * intake.emergencyFundTargetMonths)
              : 1,
          highestDebtApr: intake.debts.reduce((m, d) => Math.max(m, d.apr), 0),
          existing: (intake.existingHoldings ?? []).map((h) => ({
            ticker: h.ticker,
            name: h.name,
            type: h.type,
            value: h.value,
          })),
        }),
      }, 25_000);
      setReview(await res.json());
    } catch {
      setReview(null);
    } finally {
      setLoading(false);
    }
  }, [portfolio, profile.riskScore, intake, monthly]);

  useEffect(() => {
    void runReview();
    // Re-runs when the portfolio or profile changes.
  }, [runReview]);

  /** Applies the whole suggested target in one step. */
  function reconfigure() {
    if (!review) return;
    const picks: PlanPick[] = review.target.map((p) => ({
      ticker: p.ticker,
      name: p.name,
      type: p.type,
      allocationPct: p.allocationPct,
      price: p.price,
      why: p.why,
    }));
    const amount = invested > 0 ? invested + portfolio.cash : monthly;
    investPlan(picks, amount);
    const now = new Date().toISOString();
    try {
      localStorage.setItem(LAST_REVIEW_KEY, now);
    } catch {
      /* ignore */
    }
    setLastReviewed(now);
    setApplied(true);
    syncToAccount();
    setTimeout(() => setApplied(false), 4000);
  }

  const material = review?.actions.filter((a) => a.material) ?? [];
  const minor = review?.actions.filter((a) => !a.material && a.kind !== "hold") ?? [];
  const holds = review?.actions.filter((a) => a.kind === "hold") ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">Your long-term plan</h1>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Re-screened against the whole US market for your risk level and {intake.timeHorizonYears}-year
            horizon. We check weekly — or sooner if something moves enough to matter.
          </p>
        </div>
        <button
          onClick={runReview}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-3.5 py-2 text-xs font-semibold text-text-secondary hover:bg-surface disabled:opacity-50"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          Re-check now
        </button>
      </div>

      {loading && !review ? (
        <Card>
          <div className="flex items-center gap-2 py-10 text-sm text-text-muted">
            <Loader2 size={16} className="animate-spin" /> Screening the market against your plan…
          </div>
        </Card>
      ) : !review ? (
        <Card>
          <p className="py-8 text-center text-sm text-text-muted">
            Couldn&apos;t build a review right now.{" "}
            <button onClick={runReview} className="text-brand hover:underline">
              Try again
            </button>
          </p>
        </Card>
      ) : (
        <>
          {/* Urgency banner */}
          <Card
            className={
              review.urgency === "attention"
                ? "border-status-warning/40 bg-status-warning/5"
                : "border-border-strong"
            }
          >
            <div className="flex items-start gap-2.5">
              {review.urgency === "attention" ? (
                <TriangleAlert size={17} className="mt-0.5 shrink-0 text-status-warning" />
              ) : (
                <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-status-good" />
              )}
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  {review.urgency === "attention"
                    ? "Worth acting on now"
                    : "Your plan is on track"}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                  {review.urgencyReason}
                </p>
                <p className="mt-1 text-[11px] text-text-muted">
                  Screened {review.screened.toLocaleString()} US-listed securities
                  {lastReviewed && <> · last reconfigured {formatDate(lastReviewed, { month: "short", day: "numeric" })}</>}
                </p>
              </div>
            </div>
          </Card>

          {/* Suggested changes */}
          <Card>
            <CardHeader
              title="Suggested changes"
              subtitle={
                material.length === 0
                  ? "Nothing material to change — the small stuff below isn't worth a transaction"
                  : `${material.length} change${material.length === 1 ? "" : "s"} worth making`
              }
              action={
                <button
                  onClick={reconfigure}
                  disabled={review.target.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
                >
                  {applied ? <CheckCircle2 size={14} /> : <Sparkles size={14} />}
                  {applied ? "Applied" : "Reconfigure"}
                </button>
              }
            />

            {material.length === 0 && minor.length === 0 ? (
              <p className="py-6 text-center text-sm text-text-muted">
                Your holdings already match the target mix.
              </p>
            ) : (
              <div className="space-y-2.5">
                {material.map((a) => (
                  <ActionRow key={`${a.kind}-${a.ticker}`} action={a} />
                ))}
                {minor.length > 0 && (
                  <details className="rounded-xl border border-border-strong bg-surface p-3">
                    <summary className="cursor-pointer text-xs font-medium text-text-secondary">
                      {minor.length} smaller adjustment{minor.length === 1 ? "" : "s"} — below the
                      threshold where trading is worth it
                    </summary>
                    <div className="mt-2.5 space-y-2.5">
                      {minor.map((a) => (
                        <ActionRow key={`${a.kind}-${a.ticker}`} action={a} muted />
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}

            {holds.length > 0 && (
              <p className="mt-3 text-[11px] text-text-muted">
                Holding as-is: {holds.map((h) => h.ticker).join(", ")}.
              </p>
            )}

            <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
              &quot;Reconfigure&quot; applies the full target mix at once, in paper money. Real
              rebalancing has tax and fee consequences this prototype doesn&apos;t model.
            </p>
          </Card>

          {/* Projected returns: current vs suggested */}
          <Card>
            <CardHeader
              title="Projected value"
              subtitle="Your portfolio today versus the suggested mix"
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-text-muted">
                    <th className="pb-2 font-medium">Horizon</th>
                    <th className="pb-2 text-right font-medium">Current plan</th>
                    <th className="pb-2 text-right font-medium">
                      Suggested plan
                      <HelpTip title="Central projection">{GLOSSARY.centralProjection}</HelpTip>
                    </th>
                    <th className="pb-2 text-right font-medium">
                      Likely range (suggested)
                      <HelpTip title="Likely range">{GLOSSARY.likelyRange}</HelpTip>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {review.projections.map((p) => {
                    const better = p.suggested.central >= p.current.central;
                    return (
                      <tr key={p.horizon}>
                        <td className="py-2.5 text-text-secondary">{p.horizon}</td>
                        <td className="py-2.5 text-right tabular-nums text-text-secondary">
                          {formatCurrency(p.current.central)}
                        </td>
                        <td
                          className={`py-2.5 text-right font-semibold tabular-nums ${
                            better ? "text-status-good" : "text-text-primary"
                          }`}
                        >
                          {formatCurrency(p.suggested.central)}
                        </td>
                        <td className="py-2.5 text-right text-xs tabular-nums text-text-muted">
                          {formatCurrency(p.suggested.low)} – {formatCurrency(p.suggested.high)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
              Estimates from long-run asset-class behavior at 90% confidence, not forecasts. The
              week and month rows have enormous ranges relative to their central figures — that&apos;s
              the honest picture of short-term investing, and the reason the plan is built around
              years rather than weeks.
            </p>
          </Card>

          {/* The target mix itself */}
          <Card>
            <CardHeader title="The target mix" subtitle="Largest position first" />
            <div className="space-y-3">
              {review.target.map((p) => (
                <div key={p.ticker}>
                  <div className="flex items-center gap-3">
                    <Link
                      href={`/markets/${p.ticker}`}
                      className="w-16 shrink-0 text-sm font-semibold text-text-primary hover:text-brand"
                    >
                      {p.ticker}
                    </Link>
                    <span className="min-w-0 flex-1">
                      <span className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-text-secondary">{p.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-text-muted">
                          <span className="font-semibold text-brand">{p.allocationPct}%</span> ·{" "}
                          {formatCurrency(p.dollarAmount)}
                        </span>
                      </span>
                      <span className="block h-1.5 rounded-full bg-border-strong">
                        <span
                          className="block h-full rounded-full bg-brand"
                          style={{ width: `${p.allocationPct}%` }}
                        />
                      </span>
                    </span>
                  </div>
                  <p className="mt-1 pl-[4.75rem] text-[11px] leading-relaxed text-text-muted">
                    {p.why}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function ActionRow({ action, muted = false }: { action: PlanAction; muted?: boolean }) {
  const tone =
    action.kind === "buy" || action.kind === "increase"
      ? { color: "text-status-good", bg: "bg-status-good/10", Icon: ArrowUpRight }
      : action.kind === "sell" || action.kind === "reduce"
        ? { color: "text-status-critical", bg: "bg-status-critical/10", Icon: ArrowDownRight }
        : { color: "text-text-muted", bg: "bg-surface", Icon: Minus };

  const label: Record<PlanAction["kind"], string> = {
    buy: "Buy",
    sell: "Sell",
    increase: "Add to",
    reduce: "Trim",
    hold: "Hold",
  };

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border border-border-strong p-3 ${muted ? "opacity-75" : ""}`}
    >
      <span
        className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${tone.bg} ${tone.color}`}
      >
        <tone.Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-primary">
          {label[action.kind]}{" "}
          <Link href={`/markets/${action.ticker}`} className="hover:text-brand">
            {action.ticker}
          </Link>
          <span className="ml-1.5 text-xs font-normal text-text-muted">
            {action.currentPct.toFixed(0)}% → {action.targetPct.toFixed(0)}%
          </span>
        </p>
        <p className="text-[11px] leading-relaxed text-text-secondary">{action.reason}</p>
      </div>
      {action.dollarDelta !== 0 && (
        <span
          className={`shrink-0 text-sm font-semibold tabular-nums ${action.dollarDelta > 0 ? "text-status-good" : "text-status-critical"}`}
        >
          {action.dollarDelta > 0 ? "+" : "−"}
          {formatCurrency(Math.abs(action.dollarDelta))}
        </span>
      )}
    </div>
  );
}
