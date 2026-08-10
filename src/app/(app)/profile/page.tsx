"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, KeyRound, Link2, LogOut, RotateCcw, Trash2 } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { RiskSlider } from "@/components/charts/RiskSlider";
import { useProfile } from "@/lib/profile-store";
import { usePortfolio } from "@/lib/portfolio-store";
import { useDayTradingBook } from "@/lib/trading/book";
import { useGoals } from "@/lib/goals-store";
import { loadHistory, type ValuePoint } from "@/lib/value-history";
import { buildWeeklyEmail } from "@/lib/email-data";
import { renderWeeklyEmail } from "@/lib/email-template";
import { riskLabelForScore } from "@/lib/mock-data";
import { useAnnouncePage } from "@/lib/page-context";
import { SYNCED_KEYS, collectLocalState } from "@/lib/auth/local-state";
import type { UserProfile } from "@/lib/types";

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
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
          checked ? "bg-brand" : "bg-border-strong"
        }`}
      >
        {/* `left-0.5` is load-bearing. Without it the knob's static position is the
            CENTER of the button — buttons are `text-align: center` in the UA
            stylesheet — so the translate started from 22px and threw the knob 18px
            clear of the pill. Anchoring it to the left edge makes the offsets mean
            what they read as. */}
        <span
          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

const pwInput =
  "w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40";

/**
 * The weekly email, rendered from this user's own numbers.
 *
 * Everything it needs — the portfolio, the day-trading book, the recorded value
 * history — lives in localStorage, so the browser is the only place that knows
 * them. The preview used to come from a server route built on the sample data,
 * which is why it greeted everyone as Alex and reported a portfolio of $50,406
 * regardless of what they actually held.
 */
function useWeeklyEmailHtml(profile: UserProfile): { html: string | null } {
  const { data: portfolio, loaded: portfolioLoaded } = usePortfolio();
  const { book, loaded: bookLoaded } = useDayTradingBook();
  const { goals } = useGoals();

  // Read once, on the client, at first render. The page renders the same "building
  // your report" placeholder either side of hydration — `ready` is false until the
  // stores' own load effects have run — so there's nothing for this to mismatch.
  const [history] = useState<ValuePoint[]>(() =>
    typeof window === "undefined" ? [] : loadHistory(),
  );
  const [benchmarkWeekPct, setBenchmarkWeekPct] = useState(0);

  // The one number the client can't know on its own. A failure leaves it at 0,
  // which the template renders as a flat market rather than as an error.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/market/history?ticker=SPY&tf=1W")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && typeof d?.changePct === "number") setBenchmarkWeekPct(d.changePct);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const ready = portfolioLoaded && bookLoaded;

  const html = useMemo(() => {
    if (!ready) return null;
    return renderWeeklyEmail(
      buildWeeklyEmail({
        profile,
        portfolio,
        book,
        history,
        benchmarkWeekPct,
        // The goal furthest along is the one worth reporting progress on.
        goal: [...goals].sort(
          (a, b) =>
            (b.targetAmount > 0 ? b.currentAmount / b.targetAmount : 0) -
            (a.targetAmount > 0 ? a.currentAmount / a.targetAmount : 0),
        )[0],
      }),
    );
  }, [ready, profile, portfolio, book, history, benchmarkWeekPct, goals]);

  return { html };
}

/**
 * Opens the rendered email in its own tab.
 *
 * A blob made on demand rather than a URL held in state: the HTML is built here on
 * the client, so there is no server route that could serve it, and minting the blob
 * inside the click keeps it alive exactly as long as it's needed.
 */
function openFullSize(html: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  window.open(url, "_blank", "noopener,noreferrer");
  // Revoked on a delay: revoking immediately races the new tab's own load.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function ProfilePage() {
  useAnnouncePage("Profile");
  const router = useRouter();
  const { profile, update, loaded } = useProfile();
  const [pendingRisk, setPendingRisk] = useState<number | null>(null);
  // Fed the page's own profile rather than reading it again: two instances of the
  // store would drift the moment anything on this page edited it.
  const { html: emailHtml } = useWeeklyEmailHtml(profile);

  const [pwOpen, setPwOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Set when the deletion was only partial, so we say so instead of implying
  // everything is gone.
  const [deleteNote, setDeleteNote] = useState<string | null>(null);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwBusy(true);
    setPwMsg(null);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const body = await res.json();
      if (!res.ok) {
        setPwMsg({ ok: false, text: body.error ?? "Couldn't change your password." });
        return;
      }
      setPwMsg({ ok: true, text: "Password updated. Other devices have been signed out." });
      setCurrentPw("");
      setNewPw("");
    } catch {
      setPwMsg({ ok: false, text: "Couldn't reach the server." });
    } finally {
      setPwBusy(false);
    }
  }

  async function signOut() {
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
    } catch {
      /* sign out locally regardless */
    }
    router.push("/signin");
  }

  /** Downloads everything stored about the user as a JSON file. */
  function exportData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile,
      ...collectLocalState(),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `vestly-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function deleteEverything() {
    let note: string | null = null;
    try {
      const body = await fetch("/api/auth/delete", { method: "POST" }).then((r) => r.json());
      note = body?.note ?? null;
    } catch {
      /* still clear locally */
    }
    try {
      for (const key of SYNCED_KEYS) localStorage.removeItem(key);
      localStorage.removeItem("ia-value-history");
      localStorage.removeItem("ia-plan-last-review");
      localStorage.removeItem("ia-last-seen");
    } catch {
      /* ignore */
    }

    // Hold here if any of it survived — walking the user out to onboarding would
    // imply a clean wipe that didn't happen.
    if (note) {
      setDeleteNote(note);
      return;
    }
    router.push("/onboarding");
  }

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
          subtitle="Your actual numbers — long-term and short-term value, the benchmark, and your goal. No upsell."
          action={
            emailHtml ? (
              <button
                type="button"
                onClick={() => openFullSize(emailHtml)}
                className="text-xs font-medium text-brand hover:underline"
              >
                Open full size
              </button>
            ) : null
          }
        />
        <div className="overflow-hidden rounded-xl border border-border-strong">
          {emailHtml ? (
            <iframe
              srcDoc={emailHtml}
              title="Weekly email preview"
              sandbox=""
              className="h-[640px] w-full bg-white"
            />
          ) : (
            <div className="flex h-[640px] items-center justify-center bg-white text-sm text-text-muted">
              Building your report…
            </div>
          )}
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
        {!pwOpen ? (
          <button
            onClick={() => {
              setPwOpen(true);
              setPwMsg(null);
            }}
            className="flex w-full items-center justify-between rounded-xl border border-border-strong p-3.5 text-left hover:bg-surface"
          >
            <span className="flex items-center gap-2 text-sm font-medium text-text-primary">
              <KeyRound size={16} className="text-text-muted" /> Change password
            </span>
          </button>
        ) : (
          <form onSubmit={changePassword} className="space-y-2.5">
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Current password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              required
              className={pwInput}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="New password (8+ characters, with a number)"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              required
              className={pwInput}
            />
            {pwMsg && (
              <p
                className={`text-xs ${pwMsg.ok ? "text-status-good" : "text-status-critical"}`}
              >
                {pwMsg.text}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={pwBusy}
                className="rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
              >
                {pwBusy ? "Saving…" : "Update password"}
              </button>
              <button
                type="button"
                onClick={() => setPwOpen(false)}
                className="rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-surface"
              >
                Cancel
              </button>
            </div>
            <p className="text-[11px] text-text-muted">
              Changing your password signs out every other device.
            </p>
          </form>
        )}
        <button
          onClick={signOut}
          className="mt-2 flex w-full items-center gap-2 rounded-xl border border-border-strong p-3.5 text-left text-sm font-medium text-text-primary hover:bg-surface"
        >
          <LogOut size={16} className="text-text-muted" /> Sign out
        </button>
      </Card>

      <Card>
        <CardHeader title="Data & privacy" />
        <div className="space-y-2">
          <button
            onClick={exportData}
            className="flex w-full items-center gap-2 rounded-xl border border-border-strong p-3.5 text-left text-sm font-medium text-text-primary hover:bg-surface"
          >
            <Download size={16} className="text-text-muted" /> Export my financial data
          </button>
          {deleteNote ? (
            <div className="rounded-xl border border-status-warning/40 bg-status-warning/5 p-3.5">
              <p className="text-sm font-semibold text-text-primary">Partly deleted</p>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">{deleteNote}</p>
              <button
                onClick={() => router.push("/onboarding")}
                className="mt-3 rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-surface"
              >
                Got it
              </button>
            </div>
          ) : !confirmDelete ? (
            <button
              onClick={() => setConfirmDelete(true)}
              className="flex w-full items-center gap-2 rounded-xl border border-status-critical/30 p-3.5 text-left text-sm font-medium text-status-critical hover:bg-status-critical/5"
            >
              <Trash2 size={16} /> Delete my data
            </button>
          ) : (
            <div className="rounded-xl border border-status-critical/40 bg-status-critical/5 p-3.5">
              <p className="text-sm font-semibold text-status-critical">
                Delete your account and all data?
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                This removes your account, your saved plan, your portfolio and your day-trading
                history. It cannot be undone. Export first if you want a copy.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  onClick={deleteEverything}
                  className="rounded-full bg-status-critical px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  Yes, delete everything
                </button>
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-full border border-border-strong px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-surface"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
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
