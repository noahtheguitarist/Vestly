"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Loader2, Lock, Mail } from "lucide-react";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";
import { applyLocalState, syncToAccount } from "@/lib/auth/local-state";

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40";

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Couldn't sign you in.");
        return;
      }
      // Pull the account's saved state back down into this browser.
      const session = await fetch("/api/auth/session").then((r) => r.json());
      applyLocalState({
        profileName: body.user.name,
        profileEmail: body.user.email,
        saved: session?.data,
      });

      // Nothing saved server-side yet — this is the first sign-in after a signup
      // that had to wait on email confirmation. Push what's in this browser up,
      // so the plan built during onboarding isn't stranded here.
      if (!session?.data || Object.keys(session.data).length === 0) syncToAccount();

      router.push("/dashboard");
    } catch {
      setError("Couldn't reach the server. Is the dev server still running?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-7 flex items-center justify-center gap-2.5">
        <VestlyMark size={34} />
        <VestlyWordmark className="text-xl" />
      </div>

      <h1 className="text-center text-2xl font-semibold text-text-primary">Welcome back</h1>
      <p className="mt-2 text-center text-sm text-text-secondary">
        Sign in to see your portfolio. We ask again after a week away, for your security.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-3">
        <label className="relative block">
          <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            className={inputClass}
            type="email"
            placeholder="Email address"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label className="relative block">
          <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            className={inputClass}
            type="password"
            placeholder="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>

        <div className="flex justify-end">
          <Link href="/forgot" className="text-xs text-text-muted hover:text-text-primary">
            Forgot your password?
          </Link>
        </div>

        {error && (
          <p className="rounded-lg border border-status-critical/30 bg-status-critical/5 px-3 py-2 text-xs text-status-critical">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : null}
          Sign in
          {!busy && <ArrowRight size={16} />}
        </button>
      </form>

      <p className="mt-5 text-center text-xs text-text-secondary">
        New to Vestly?{" "}
        <Link href="/onboarding" className="font-medium text-brand hover:underline">
          Build your plan
        </Link>
      </p>
    </div>
  );
}
