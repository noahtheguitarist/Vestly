"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Mail, MailCheck } from "lucide-react";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await fetch("/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
    } catch {
      // Deliberately ignored — see below. The confirmation is identical either
      // way, so a network hiccup shouldn't be reported as "that email is wrong".
    } finally {
      setBusy(false);
      setSent(true);
    }
  }

  if (sent) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <div className="mb-7 flex items-center justify-center gap-2.5">
          <VestlyMark size={34} />
          <VestlyWordmark className="text-xl" />
        </div>
        <div className="rounded-2xl border border-border-strong bg-surface-raised p-6 text-center">
          <MailCheck size={44} className="mx-auto mb-3 text-brand" />
          <h1 className="text-xl font-semibold text-text-primary">Check your inbox</h1>
          {/* Never confirms whether the address is registered — that would make
              this form a way to discover who has an account here. */}
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            If <strong className="text-text-primary">{email}</strong> has a Vestly account, a reset
            link is on its way. It works once and expires in an hour.
          </p>
          <p className="mt-3 text-xs text-text-muted">
            Nothing arriving? Check spam, and make sure that&apos;s the address you signed up with.
          </p>
          <Link
            href="/signin"
            className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Back to sign in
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

      <h1 className="text-center text-2xl font-semibold text-text-primary">
        Reset your password
      </h1>
      <p className="mt-2 text-center text-sm text-text-secondary">
        Enter the email you signed up with and we&apos;ll send you a link to set a new password.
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
            autoFocus
          />
        </label>
        <button
          type="submit"
          disabled={busy || !email.trim()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          Send me a reset link
        </button>
      </form>

      <Link
        href="/signin"
        className="mt-5 inline-flex items-center justify-center gap-1 text-xs text-text-muted hover:text-text-primary"
      >
        <ArrowLeft size={13} /> Back to sign in
      </Link>
    </div>
  );
}
