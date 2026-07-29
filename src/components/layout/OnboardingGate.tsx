"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

const PROFILE_KEY = "ia-user-profile";

/**
 * Blocks the app until onboarding is complete. A brand-new browser has no stored
 * profile, so it's treated as a new user and sent to the welcome flow — which can't
 * be escaped except by finishing it (there's no app chrome on the onboarding route).
 */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let onboarded = false;
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) onboarded = JSON.parse(raw)?.onboardingComplete === true;
    } catch {
      onboarded = false;
    }
    if (onboarded) {
      setReady(true);
    } else {
      router.replace("/onboarding");
    }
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
