"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, KeyRound, Link2, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { RiskSlider } from "@/components/charts/RiskSlider";
import { useProfile } from "@/lib/profile-store";
import { riskLabelForScore } from "@/lib/mock-data";
import { useAnnouncePage } from "@/lib/page-context";

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div>
        <p className="text-sm font-medium text-text-primary">{label}</p>
        <p className="text-xs text-text-muted">{description}</p>
      </div>
      <button
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? "bg-brand" : "bg-border-strong"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

export default function ProfilePage() {
  useAnnouncePage("Profile");
  const router = useRouter();
  const { profile, update, loaded } = useProfile();
  const [pendingRisk, setPendingRisk] = useState<number | null>(null);

  function replayOnboarding() {
    try {
      localStorage.removeItem("ia-user-profile");
      localStorage.removeItem("ia-financial-intake");
      localStorage.removeItem("ia-portfolio");
    } catch {
      // ignore
    }
    router.push("/onboarding");
  }

  if (!loaded) return null;

  const currentScore = profile.riskScore;
  const showConfirm = pendingRisk !== null && pendingRisk !== currentScore;
  const isJumpUp = pendingRisk !== null && pendingRisk > currentScore;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Profile</h1>
        <p className="mt-1 text-sm text-text-secondary">Account, risk settings, notifications, and security.</p>
      </div>

      <Card>
        <CardHeader title="Personal info" />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs text-text-muted">Name</p>
            <p className="text-sm font-medium text-text-primary">{profile.name}</p>
          </div>
          <div>
            <p className="text-xs text-text-muted">Email</p>
            <p className="text-sm font-medium text-text-primary">{profile.email}</p>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Risk score"
          subtitle="Defaults to the lowest score consistent with your financial details — jumping it up requires confirmation."
        />
        <RiskSlider
          value={pendingRisk ?? currentScore}
          onChange={(v) => setPendingRisk(v)}
          interactive
        />

        {showConfirm && (
          <div
            className={`mt-4 rounded-xl border p-3.5 text-sm ${
              isJumpUp
                ? "border-status-warning/40 bg-status-warning/10"
                : "border-brand/30 bg-brand/5"
            }`}
          >
            <p className="font-medium text-text-primary">
              Move from {riskLabelForScore(currentScore)} to {riskLabelForScore(pendingRisk!)}?
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {isJumpUp
                ? "This means larger swings in your portfolio value are expected, in exchange for higher long-term growth potential. We'll adjust future recommendations accordingly — nothing changes in your current holdings automatically."
                : "This means smaller expected swings, and typically lower long-term expected growth in exchange for more stability."}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => {
                  update({ ...profile, riskScore: pendingRisk! });
                  setPendingRisk(null);
                }}
                className="rounded-full bg-brand px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark"
              >
                Confirm
              </button>
              <button
                onClick={() => setPendingRisk(null)}
                className="rounded-full border border-border-strong px-4 py-1.5 text-xs font-semibold text-text-secondary hover:bg-surface"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Notifications" />
        <div className="divide-y divide-border">
          <Toggle
            checked={profile.notificationPrefs.weeklyEmail}
            onChange={(v) =>
              update({ ...profile, notificationPrefs: { ...profile.notificationPrefs, weeklyEmail: v } })
            }
            label="Weekly email report"
            description="Portfolio value, benchmark comparison, and a plain-language why — no upsell."
          />
          <Toggle
            checked={profile.notificationPrefs.proactiveNudges}
            onChange={(v) =>
              update({ ...profile, notificationPrefs: { ...profile.notificationPrefs, proactiveNudges: v } })
            }
            label="Proactive chatbot nudges"
            description="e.g. a large single-day move or a milestone reached. Off by default."
          />
          <Toggle
            checked={profile.notificationPrefs.downturnCheckIns}
            onChange={(v) =>
              update({ ...profile, notificationPrefs: { ...profile.notificationPrefs, downturnCheckIns: v } })
            }
            label="Downturn check-ins"
            description="A gentle, honest check-in during a significant market drop — never a sales pitch."
          />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Weekly email preview"
          subtitle="What lands in your inbox each week — portfolio, benchmark, and your goal. No upsell."
          action={
            <a
              href="/api/email/preview"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-brand hover:underline"
            >
              Open full size
            </a>
          }
        />
        <div className="overflow-hidden rounded-xl border border-border-strong">
          <iframe
            src="/api/email/preview"
            title="Weekly email preview"
            className="h-[520px] w-full bg-white"
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Linked accounts" />
        <div className="flex items-center justify-between rounded-xl border border-dashed border-border-strong p-3.5">
          <div className="flex items-center gap-2 text-text-muted">
            <Link2 size={16} />
            <span className="text-sm">Brokerage connection</span>
          </div>
          <span className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-text-muted">
            Coming soon
          </span>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          We&apos;re recommend-only for now — no trades are placed on your behalf. When execution
          ships, every trade will require your explicit confirmation with the exact $ amount,
          ticker, and current price.
        </p>
      </Card>

      <Card>
        <CardHeader title="Security" />
        <div className="space-y-2">
          <button className="flex w-full items-center justify-between rounded-xl border border-border-strong p-3.5 text-left hover:bg-surface">
            <span className="flex items-center gap-2 text-sm font-medium text-text-primary">
              <KeyRound size={16} className="text-text-muted" /> Change password
            </span>
          </button>
          <button className="flex w-full items-center justify-between rounded-xl border border-border-strong p-3.5 text-left hover:bg-surface">
            <span className="flex items-center gap-2 text-sm font-medium text-text-primary">
              <ShieldCheck size={16} className="text-text-muted" /> Two-factor authentication
            </span>
            <span className="text-xs text-text-muted">Not enabled</span>
          </button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Data & privacy" />
        <div className="space-y-2">
          <button className="flex w-full items-center gap-2 rounded-xl border border-border-strong p-3.5 text-left text-sm font-medium text-text-primary hover:bg-surface">
            <Download size={16} className="text-text-muted" /> Export my financial data
          </button>
          <button className="flex w-full items-center gap-2 rounded-xl border border-status-critical/30 p-3.5 text-left text-sm font-medium text-status-critical hover:bg-status-critical/5">
            <Trash2 size={16} /> Delete my data
          </button>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Onboarding"
          subtitle="Replay the welcome walkthrough from a clean slate — useful for a fresh look or a demo."
        />
        <button
          onClick={replayOnboarding}
          className="flex w-full items-center gap-2 rounded-xl border border-border-strong p-3.5 text-left text-sm font-medium text-text-primary hover:bg-surface"
        >
          <RotateCcw size={16} className="text-text-muted" /> Replay onboarding
        </button>
      </Card>
    </div>
  );
}
