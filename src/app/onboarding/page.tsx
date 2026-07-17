"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, TrendingUp, MessageCircle, CheckCircle2 } from "lucide-react";
import { IntakeForm } from "@/components/finances/IntakeForm";
import { FINANCIAL_INTAKE, USER_PROFILE, riskLabelForScore, safeToInvest } from "@/lib/mock-data";
import { computeRiskScore } from "@/lib/risk-scoring";
import { formatCurrency } from "@/lib/format";
import type { FinancialIntake } from "@/lib/types";

const STEPS = ["Welcome", "Your finances", "Your risk profile", "Ready"] as const;

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [intake, setIntake] = useState<FinancialIntake>(FINANCIAL_INTAKE);
  const riskScore = computeRiskScore(intake);
  const { amount: safeAmount, reasons } = safeToInvest(intake);

  function finish() {
    try {
      localStorage.setItem("ia-financial-intake", JSON.stringify(intake));
      localStorage.setItem(
        "ia-user-profile",
        JSON.stringify({ ...USER_PROFILE, riskScore, riskLabel: riskLabelForScore(riskScore), onboardingComplete: true }),
      );
    } catch {
      // non-critical for a prototype
    }
    router.push("/dashboard");
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      <div className="mb-8 flex items-center justify-center gap-1.5">
        {STEPS.map((s, i) => (
          <div
            key={s}
            className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-brand" : "bg-border-strong"}`}
          />
        ))}
      </div>

      {step === 0 && (
        <div className="space-y-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-white">
            <TrendingUp size={26} />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-text-primary">
              Let&apos;s figure out how much you can safely invest — and where
            </h1>
            <p className="mt-2 text-sm text-text-secondary">
              This isn&apos;t licensed financial advice, and we&apos;ll never pretend otherwise. But
              we will show you our full reasoning, every time — the numbers, the upside, and the
              downside.
            </p>
          </div>

          <div className="space-y-3 text-left">
            <HowItWorksRow
              icon={<ShieldCheck size={18} />}
              title="We check the basics first"
              body="Emergency fund and high-interest debt come before any investment recommendation — even if that means starting at $0."
            />
            <HowItWorksRow
              icon={<TrendingUp size={18} />}
              title="Every recommendation includes the why"
              body="Historical performance, what could go up, what could go down, and how it fits your goals — never a bare ticker."
            />
            <HowItWorksRow
              icon={<MessageCircle size={18} />}
              title="We normalize volatility, honestly"
              body="Markets move. We'll help you tell a paper loss from a realized one, and we'll never talk you out of a genuinely prudent decision."
            />
          </div>

          <button
            onClick={() => setStep(1)}
            className="w-full rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Get started
          </button>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-text-primary">A few numbers about your finances</h1>
            <p className="mt-1 text-sm text-text-secondary">
              This is a structured form, not an interview — answer what you can, you can always
              update it later in Finances.
            </p>
          </div>
          <IntakeForm value={intake} submitLabel="Continue" onSubmit={(next) => { setIntake(next); setStep(2); }} />
          <button onClick={() => setStep(0)} className="text-xs text-text-muted hover:text-text-primary">
            ← Back
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5 text-center">
          <h1 className="text-xl font-semibold text-text-primary">Your risk profile</h1>
          <p className="text-sm text-text-secondary">
            Based on your time horizon, stated comfort with risk, income stability, and safety
            net — we default to the lowest score consistent with your data.
          </p>

          <div className="rounded-2xl border border-border-strong bg-surface-raised p-6">
            <p className="text-3xl font-semibold text-brand">{riskLabelForScore(riskScore)}</p>
            <p className="mt-1 text-xs text-text-muted">{riskScore} / 10</p>
            <div className="mt-4 h-2 rounded-full bg-border-strong">
              <div className="h-full rounded-full bg-brand" style={{ width: `${(riskScore / 10) * 100}%` }} />
            </div>
          </div>

          <div className="rounded-2xl border border-border-strong bg-surface-raised p-4 text-left">
            <p className="text-xs font-medium uppercase tracking-wide text-brand">
              Safe to invest, right now
            </p>
            <p className="mt-1 text-2xl font-semibold text-text-primary">{formatCurrency(safeAmount)}</p>
            {reasons.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs text-text-secondary">
                {reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-text-secondary">
                Your emergency fund and debt look good — this is available after expenses and your
                existing contributions.
              </p>
            )}
          </div>

          <div className="flex gap-2">
            <button onClick={() => setStep(1)} className="flex-1 rounded-full border border-border-strong py-2.5 text-sm font-medium text-text-secondary hover:bg-surface">
              Back
            </button>
            <button onClick={() => setStep(3)} className="flex-1 rounded-full bg-brand py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
              This looks right
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6 text-center">
          <CheckCircle2 size={48} className="mx-auto text-status-good" />
          <div>
            <h1 className="text-2xl font-semibold text-text-primary">You&apos;re set up</h1>
            <p className="mt-2 text-sm text-text-secondary">
              Your Dashboard is ready. You can adjust your risk score, update your finances, or ask
              the assistant anything at any time — nothing here is locked in.
            </p>
          </div>
          <button
            onClick={finish}
            className="w-full rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Go to my dashboard
          </button>
        </div>
      )}
    </div>
  );
}

function HowItWorksRow({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-3 rounded-xl border border-border-strong p-3.5">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
        {icon}
      </div>
      <div>
        <p className="text-sm font-medium text-text-primary">{title}</p>
        <p className="text-xs text-text-secondary">{body}</p>
      </div>
    </div>
  );
}
