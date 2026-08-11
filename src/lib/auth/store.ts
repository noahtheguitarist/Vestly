// The app's account API, and the one place that decides where accounts live.
//
// With NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY set, that's
// Supabase Auth. Without them the app falls back to the local JSON store, which
// keeps `npm run dev` working on a fresh clone with no keys — the same pattern the
// market-data modules use. Every route talks to this module and neither one leaks
// through, so the backend can change without touching a route.
//
// Sessions are cookies either way; the difference is who mints them. Supabase's
// SSR client writes its own token cookies, so the functions below handle the
// session cookie only on the file-store path.
import "server-only";
import { cookies } from "next/headers";
import * as file from "./file-store";
import * as remote from "./supabase-store";
import { supabaseConfigured } from "./supabase";
import { mailerConfigured } from "@/lib/email/send";
import type { PublicUser, ResetParams, RosterRow, VerifyOutcome, VerifyParams } from "./shared";

export { emailProblem, passwordProblem } from "./shared";
export type { PublicUser, ResetParams, RosterRow, VerifyOutcome, VerifyParams } from "./shared";

/** Which backend is live. Surfaced so routes can explain themselves to the user. */
export function accountBackend(): "supabase" | "file" {
  return supabaseConfigured() ? "supabase" : "file";
}

const SESSION_COOKIE = "vestly_session";
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // a week — matches the re-auth rule

async function fileToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

async function setFileToken(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export interface CreatedAccount {
  ok: true;
  user: PublicUser;
  /** False when the backend requires email confirmation before a first sign-in. */
  signedIn: boolean;
  /**
   * Set only when this app has to send the confirmation email itself. Supabase
   * sends its own, and leaves this undefined.
   */
  verifyToken?: string;
}

export async function createAccount(input: {
  name: string;
  email: string;
  password: string;
  data?: Record<string, unknown>;
  /** Where the confirmation link should land. Absolute URL. */
  redirectTo?: string;
}): Promise<CreatedAccount | { ok: false; error: string }> {
  if (supabaseConfigured()) {
    const result = await remote.createAccount(input);
    if (!result.ok) return result;
    return { ok: true, user: result.user, signedIn: result.signedIn };
  }

  const result = await file.createAccount(input);
  if (!result.ok) return result;
  await setFileToken(result.token);
  return { ok: true, user: result.user, signedIn: true, verifyToken: result.verifyToken };
}

export async function authenticate(
  email: string,
  password: string,
): Promise<{ ok: true; user: PublicUser } | { ok: false; error: string }> {
  if (supabaseConfigured()) return remote.authenticate(email, password);

  const result = await file.authenticate(email, password);
  if (!result.ok) return result;
  await setFileToken(result.token);
  return { ok: true, user: result.user };
}

export async function currentSession(): Promise<{
  user: PublicUser;
  data: Record<string, unknown>;
} | null> {
  if (supabaseConfigured()) return remote.currentSession();
  return file.userForToken(await fileToken());
}

export async function endSession(): Promise<void> {
  if (supabaseConfigured()) {
    await remote.endSession();
    return;
  }
  await file.endSession(await fileToken());
  (await cookies()).delete(SESSION_COOKIE);
}

export async function saveUserData(data: Record<string, unknown>): Promise<boolean> {
  if (supabaseConfigured()) return remote.saveUserData(data);
  return file.saveUserData(await fileToken(), data);
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (supabaseConfigured()) return remote.changePassword(currentPassword, newPassword);
  return file.changePassword(await fileToken(), currentPassword, newPassword);
}

export async function deleteAccount(): Promise<{ ok: boolean; note?: string }> {
  if (supabaseConfigured()) return remote.deleteAccount();

  const ok = await file.deleteAccount(await fileToken());
  (await cookies()).delete(SESSION_COOKIE);
  return { ok };
}

// ---------------------------------------------------------------------------
// Email confirmation
// ---------------------------------------------------------------------------

export async function verifyEmail(
  params: VerifyParams,
): Promise<{ outcome: VerifyOutcome; user?: PublicUser }> {
  if (supabaseConfigured()) return remote.verifyEmailToken(params);
  return file.verifyEmailToken(params.token);
}

/**
 * Sends another confirmation email. Supabase sends it directly; the file store
 * mints a token and hands it back for this app to mail via Resend.
 */
export async function resendVerification(
  email: string,
  redirectTo?: string,
): Promise<
  | { ok: true; sendOurselves: false }
  | { ok: true; sendOurselves: true; token: string; name: string; email: string }
  | { ok: false }
> {
  if (supabaseConfigured()) {
    const result = await remote.resendVerification(email, redirectTo);
    return result.ok ? { ok: true, sendOurselves: false } : { ok: false };
  }

  const result = await file.newVerifyToken(email);
  if (!result.ok) return { ok: false };
  return {
    ok: true,
    sendOurselves: true,
    token: result.token,
    name: result.name,
    email: result.email,
  };
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

/**
 * Starts a "forgot password" flow, and says who is putting the mail in the post.
 *
 * Three paths, in descending order of how reliably the message actually arrives:
 *
 *   1. Supabase + the secret key + Resend — mint the recovery token here and send
 *      it ourselves. Preferred, because it is the only path whose delivery this
 *      app can see succeed or fail.
 *   2. Supabase alone — ask Supabase to mail its own link. Whether anything
 *      arrives depends entirely on that project's SMTP settings, which is what
 *      made resets silently do nothing here.
 *   3. No Supabase — the file store mints a token and hands it back.
 *
 * `resetUrl` is fully formed rather than a bare token, because the two token kinds
 * ride on different query parameters and only this module knows which one it just
 * produced. No branch ever reveals whether the address exists — see the note in
 * `file-store.newResetToken`.
 */
export async function requestPasswordReset(
  email: string,
  /** Absolute URL of the reset screen, e.g. `https://example.com/reset`. */
  resetBase: string,
): Promise<
  | { ok: true; sendOurselves: false }
  | { ok: true; sendOurselves: true; resetUrl: string; name: string; email: string }
  | { ok: false }
> {
  const q = (params: Record<string, string>) =>
    `${resetBase}?${new URLSearchParams(params).toString()}`;

  if (supabaseConfigured()) {
    if (mailerConfigured()) {
      const minted = await remote.recoveryToken(email, resetBase);
      if (minted) {
        return {
          ok: true,
          sendOurselves: true,
          // The shape `completePasswordReset` redeems via verifyOtp.
          resetUrl: q({ token_hash: minted.token, type: "recovery" }),
          name: minted.name,
          email: minted.email,
        };
      }
      // No secret key, or no such account. Fall through: Supabase's own mailer is
      // the weaker option, but it is also the one that can't tell us which it was.
    }
    const result = await remote.requestPasswordReset(email, resetBase);
    return result.ok ? { ok: true, sendOurselves: false } : { ok: false };
  }

  const result = await file.newResetToken(email);
  if (!result.ok) return { ok: false };
  return {
    ok: true,
    sendOurselves: true,
    resetUrl: q({ token: result.token }),
    name: result.name,
    email: result.email,
  };
}

/** Finishes the reset. `token` is ours; everything else comes off a Supabase link. */
export async function completePasswordReset(
  params: ResetParams,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (supabaseConfigured()) {
    return remote.completePasswordReset(params, params.newPassword);
  }
  if (!params.token) return { ok: false, error: "That reset link is missing its token." };
  const result = await file.resetPassword(params.token, params.newPassword);
  if (result.ok) (await cookies()).delete(SESSION_COOKIE);
  return result;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function userRoster(): Promise<RosterRow[]> {
  if (supabaseConfigured()) return remote.userRoster();
  return file.userRoster();
}

/** False when the roster can't be read — Supabase without the secret key. */
export function rosterAvailable(): boolean {
  return supabaseConfigured() ? remote.rosterAvailable() : true;
}
