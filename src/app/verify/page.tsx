"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, MailQuestion, Loader2 } from "lucide-react";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";

export default function VerifyPage() {
  return (
    <Suspense fallback={null}>
      <Verify />
    </Suspense>
  );
}

function Verify() {
  const params = useSearchParams();
  const status = params.get("status") ?? "invalid";
  const email = params.get("email") ?? "";

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-8 flex items-center justify-center gap-2.5">
        <VestlyMark size={34} />
        <VestlyWordmark className="text-xl" />
      </div>

      <div className="rounded-2xl border border-border-strong bg-surface-raised p-6 text-center">
        {status === "verified" && (
          <Outcome
            icon={<CheckCircle2 size={44} className="text-status-good" />}
            title="Email confirmed"
            body={
              <>
                {email && <strong className="text-text-primary">{email}</strong>}
                {email ? " is confirmed. " : "Your email is confirmed. "}
                That&apos;s the address we&apos;ll use to get you back into your account.
              </>
            }
          />
        )}

        {status === "already" && (
          <Outcome
            icon={<CheckCircle2 size={44} className="text-status-good" />}
            title="Already confirmed"
            body={<>This email was confirmed previously — nothing else to do.</>}
          />
        )}

        {status === "expired" && (
          <Outcome
            icon={<Clock size={44} className="text-status-warning" />}
            title="That link has expired"
            body={<>Confirmation links last 24 hours. Send yourself a fresh one below.</>}
            action={<ResendForm defaultEmail={email} />}
          />
        )}

        {status === "invalid" && (
          <Outcome
            icon={<MailQuestion size={44} className="text-text-muted" />}
            title="We couldn't read that link"
            body={
              <>
                The link may have been cut off by your mail app, or it&apos;s already been used.
                Request a new one below.
              </>
            }
            action={<ResendForm defaultEmail={email} />}
          />
        )}

        <Link
          href="/dashboard"
          className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          Go to my dashboard
        </Link>
        <Link
          href="/signin"
          className="mt-3 inline-block text-xs text-text-muted hover:text-text-primary"
        >
          Sign in with a different account
        </Link>
      </div>
    </div>
  );
}

function Outcome({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <>
      <div className="mb-3 flex justify-center">{icon}</div>
      <h1 className="text-xl font-semibold text-text-primary">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-text-secondary">{body}</p>
      {action}
    </>
  );
}

function ResendForm({ defaultEmail }: { defaultEmail: string }) {
  const [email, setEmail] = useState(defaultEmail);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");

  async function resend() {
    if (!email.trim()) return;
    setState("sending");
    try {
      await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
    } catch {
      /* the confirmation is best-effort; the account already exists */
    }
    setState("sent");
  }

  if (state === "sent") {
    return (
      <p className="mt-4 rounded-lg border border-border-strong bg-surface p-3 text-xs leading-relaxed text-text-secondary">
        If that address has an unconfirmed account, a new link is on its way. It expires in 24
        hours.
      </p>
    );
  }

  return (
    <div className="mt-4 flex gap-2">
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        className="min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40"
      />
      <button
        onClick={resend}
        disabled={state === "sending" || !email.trim()}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-secondary hover:bg-surface disabled:opacity-50"
      >
        {state === "sending" && <Loader2 size={13} className="animate-spin" />}
        Resend
      </button>
    </div>
  );
}
