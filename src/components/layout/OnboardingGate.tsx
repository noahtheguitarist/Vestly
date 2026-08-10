"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { awayForOverAWeek, reconcileWithAccount } from "@/lib/auth/local-state";

const PROFILE_KEY = "ia-user-profile";

/**
 * Decides, on every app load, which of three states the visitor is in:
 *
 *   no account at all        -> /onboarding, to build a plan first
 *   account but no session   -> /signin (covers "away for over a week", since the
 *                               server expires the session at exactly that point)
 *   valid session            -> straight through to the app
 *
 * The server session is the source of truth; localStorage only tells us whether to
 * send a returning visitor to sign-in rather than back through onboarding.
 */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      let onboarded = false;
      try {
        const raw = localStorage.getItem(PROFILE_KEY);
        if (raw) onboarded = JSON.parse(raw)?.onboardingComplete === true;
      } catch {
        onboarded = false;
      }

      let session: { user: unknown; data?: Record<string, unknown> } | null = null;
      try {
        session = await fetch("/api/auth/session").then((r) => r.json());
      } catch {
        session = null;
      }
      if (cancelled) return;

      if (session?.user) {
        // Last write wins. A fresh browser gets the account's saved portfolio; a
        // browser that has been used since the last sync keeps its own state and
        // pushes it up instead of having it overwritten.
        reconcileWithAccount(session.data ?? null);
        setReady(true);
        return;
      }

      // No valid session. Returning users sign in; brand-new visitors onboard.
      if (onboarded || awayForOverAWeek()) {
        router.replace("/signin");
      } else {
        router.replace("/onboarding");
      }
    }

    void check();
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-text-muted">
        <Loader2 className="animate-spin" size={22} />
      </div>
    );
  }

  return <>{children}</>;
}
