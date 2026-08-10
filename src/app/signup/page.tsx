"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Loader2, Lock, Mail, MailCheck, ShieldCheck, User } from "lucide-react";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";
import { collectLocalState, applyLocalState } from "@/lib/auth/local-state";

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set when the account exists but can't be used until the email is confirmed.
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The plan built during onboarding travels with the account, so it survives
        // a new browser or a cleared cache.
        body: JSON.stringify({ name, email, password, data: collectLocalState() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Something went wrong creating your account.");
        return;
      }
      applyLocalState({ profileName: body.user.name, profileEmail: body.user.email });

      // Some backends require the email to be confirmed before the first sign-in.
      // The plan stays in this browser either way, and syncs up once they're in.
      if (body.signedIn === false) {
        setAwaitingConfirmation(true);
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("Couldn't reach the server. Is the dev server still running?");
    } finally {
      setBusy(false);
    }
  }

  if (awaitingConfirmation) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <div className="mb-7 flex items-center justify-center gap-2.5">
          <VestlyMark size={34} />
          <VestlyWordmark className="text-xl" />
        </div>

        <div className="rounded-2xl border border-border-strong bg-surface-raised p-6 text-center">
          <div className="mb-3 flex justify-center">
            <MailCheck size={44} className="text-brand" />
          </div>
          <h1 className="text-xl font-semibold text-text-primary">Check your inbox</h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            We sent a confirmation link to{" "}
            <strong className="text-text-primary">{email}</strong>. Click it to finish setting up
            your account, then sign in.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-text-muted">
            The plan you built is still saved in this browser — it uploads to your account the
            first time you sign in.
          </p>
          <Link
            href="/signin"
            className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-7 flex items-center justify-center gap-2.5">
        <VestlyMark size={34} />
        <VestlyWordmark className="text-xl" />
      </div>

      <h1 className="text-center text-2xl font-semibold text-text-primary">Create your account</h1>
      <p className="mt-2 text-center text-sm text-text-secondary">
        This saves the plan you just built so you can pick it up on any device.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-3">
        <label className="relative block">
          <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            className={inputClass}
            placeholder="Full name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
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
            placeholder="Password (8+ characters, with a number)"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>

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
          Create account and save my plan
          {!busy && <ArrowRight size={16} />}
        </button>
      </form>

      <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-relaxed text-text-muted">
        <ShieldCheck size={13} className="mt-0.5 shrink-0" />
        <span>
          Your password is salted and hashed before it&apos;s stored — the plaintext is never
          written to disk or logged. We&apos;ll email you a confirmation, and ask you to sign in
          again if you&apos;re away for more than a week.
        </span>
      </p>

      <p className="mt-5 text-center text-xs text-text-secondary">
        Already have an account?{" "}
        <Link href="/signin" className="font-medium text-brand hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
