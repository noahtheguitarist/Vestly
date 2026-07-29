import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { OnboardingGate } from "@/components/layout/OnboardingGate";

export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return (
    <OnboardingGate>
      <AppShell>{children}</AppShell>
    </OnboardingGate>
  );
}
