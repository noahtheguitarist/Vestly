"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Lock, MailQuestion } from "lucide-react";
import { VestlyMark, VestlyWordmark } from "@/components/brand/Logo";

const inputClass =
  "w-full rounded-lg border border-border-strong bg-surface py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand/40";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPassword />
    </Suspense>
  );
}

/**
 * The URL fragment as it was when this page first saw it.
 *
 * Held outside the component because reading it is destructive: the fragment is
 * wiped from the address bar as soon as it's been captured, and React runs effects
 * twice on mount in development. Without this, the second run found an empty
 * fragment and overwrote a perfectly good recovery token with nothing — the page
 * then declared it couldn't read the link.
 */
let capturedFragment: string | null = null;

function fragmentParams(): URLSearchParams {
  const current = window.location.hash.replace(/^#/, "");
  // A fragment that's present now always wins, so arriving on a second, different
  // link in the same session reads that link rather than the remembered one.
  if (current) capturedFragment = current;
  return new URLSearchParams(capturedFragment ?? "");
}

/** Everything a reset link can carry, gathered from the query string and the fragment. */
interface LinkCredentials {
  token?: string;
  code?: string;
  tokenHash?: string;
  type?: string;
  accessToken?: string;
  refreshToken?: string;
  error?: string;
  errorCode?: string;
  errorDescription?: string;
}

function ResetPassword() {
  const router = useRouter();
  const params = useSearchParams();

  // Read on mount rather than during render: the fragment is the shape Supabase
  // actually sends here, and `useSearchParams` can't see it.
  const [link, setLink] = useState<LinkCredentials | null>(null);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  /**
   * Supabase's recovery link arrives in one of three shapes, and which one depends
   * on project settings rather than on anything this app chose:
   *
   *   `#access_token=…&refresh_token=…&type=recovery`  implicit — today's default here
   *   `?token_hash=…&type=recovery`                    the TokenHash email template
   *   `?code=…`                                        PKCE
   *
   * The fragment shapes never reach the server by themselves, so they're lifted into
   * state and posted explicitly. Reading only one of them — and posting an
   * `access_token` as if it were a PKCE `code` — is what made every reset fail with
   * "invalid or already used" on a link that had never been opened.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = fragmentParams();
    const pick = (key: string) => params.get(key) ?? hash.get(key) ?? undefined;

    setLink({
      token: pick("token"),
      code: pick("code"),
      tokenHash: pick("token_hash"),
      type: pick("type"),
      accessToken: pick("access_token"),
      refreshToken: pick("refresh_token"),
      error: pick("error"),
      errorCode: pick("error_code"),
      errorDescription: pick("error_description"),
    });

    // Drop the credentials out of the address bar. They're in state now, and a
    // recovery token has no business sitting in browser history or a shared URL.
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [params]);

  const linkPresent = Boolean(
    link &&
      (link.token ||
        link.code ||
        link.tokenHash ||
        (link.accessToken && link.refreshToken) ||
        link.error ||
        link.errorCode),
  );
  const mismatch = confirm.length > 0 && password !== confirm;

  // Supabase reports a refused link on the URL itself, so this is known before the
  // form is ever submitted — no reason to make someone type a password first.
  const deadLink = (() => {
    if (!link?.error && !link?.errorCode) return null;
    const code = `${link.errorCode ?? ""} ${link.error ?? ""}`.toLowerCase();
    const expired = code.includes("expired");
    return {
      expired,
      detail: expired
        ? "Reset links last an hour. Send yourself a fresh one and it'll work."
        : link.errorDescription?.replace(/\+/g, " ") ??
          "It may already have been used, or a newer link replaced it. Send yourself a fresh one.",
    };
  })();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Those two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...link, newPassword: password }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Couldn't reset your password.");
        return;
      }
      setDone(true);
    } catch {
      setError("Couldn't reach the server. Try again in a moment.");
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

      <div className="rounded-2xl border border-border-strong bg-surface-raised p-6">
        {done ? (
          <div className="text-center">
            <CheckCircle2 size={44} className="mx-auto mb-3 text-status-good" />
            <h1 className="text-xl font-semibold text-text-primary">Password changed</h1>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              Every device that was signed in has been signed out, including this one. Sign in
              again with your new password.
            </p>
            <button
              onClick={() => router.push("/signin")}
              className="mt-6 w-full rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Go to sign in
            </button>
          </div>
        ) : link === null ? (
          // Still reading the fragment. Rendering "we couldn't read that link" for a
          // frame here is how a working link gets accused of being broken.
          <div className="py-10 text-center">
            <Loader2 size={28} className="mx-auto animate-spin text-text-muted" />
          </div>
        ) : deadLink ? (
          <div className="text-center">
            <MailQuestion size={44} className="mx-auto mb-3 text-text-muted" />
            <h1 className="text-xl font-semibold text-text-primary">
              {deadLink.expired ? "That link has expired" : "That link is no longer valid"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">{deadLink.detail}</p>
            <Link
              href="/forgot"
              className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Send a new link
            </Link>
          </div>
        ) : !linkPresent ? (
          <div className="text-center">
            <MailQuestion size={44} className="mx-auto mb-3 text-text-muted" />
            <h1 className="text-xl font-semibold text-text-primary">
              We couldn&apos;t read that link
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              Reset links can be cut in half by some mail apps, and they only work once. Request a
              fresh one and open it straight from your inbox.
            </p>
            <Link
              href="/forgot"
              className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Send a new link
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-center text-xl font-semibold text-text-primary">
              Choose a new password
            </h1>
            <p className="mt-2 text-center text-sm text-text-secondary">
              At least 8 characters, with a letter and a number.
            </p>

            <form onSubmit={submit} className="mt-5 space-y-3">
              <label className="relative block">
                <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  className={inputClass}
                  type="password"
                  placeholder="New password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoFocus
                />
              </label>
              <label className="relative block">
                <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  className={inputClass}
                  type="password"
                  placeholder="Repeat new password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
              </label>

              {mismatch && (
                <p className="text-xs text-status-warning">Those two don&apos;t match yet.</p>
              )}
              {error && (
                <p className="rounded-lg border border-status-critical/30 bg-status-critical/5 px-3 py-2 text-xs text-status-critical">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || !password || mismatch}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                Set my new password
              </button>
            </form>

            <p className="mt-4 text-center text-[11px] leading-relaxed text-text-muted">
              Setting a new password signs out every other device, which is the point — if someone
              else had your old one, this locks them out.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
