// Account storage backed by Supabase Auth.
//
// Supabase owns the credentials: passwords are hashed by GoTrue and never reach
// this process, and sessions are its own access/refresh token pair kept in cookies
// by @supabase/ssr. What this module adds is the app's own shape on top —
// a `profiles` row per account holding the display name and the saved app state,
// guarded by row-level security so a session can only ever read its own row.
//
// Run `supabase/schema.sql` once in the SQL editor to create that table.
import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  PROFILES_TABLE,
  admin,
  anonymous,
  fromCookies,
  supabaseAdminConfigured,
} from "./supabase";
import {
  emailProblem,
  passwordProblem,
  type PublicUser,
  type RosterRow,
  type VerifyOutcome,
  type VerifyParams,
} from "./shared";

// ---------------------------------------------------------------------------
// Mapping Supabase's shapes onto the app's
// ---------------------------------------------------------------------------

function publicOf(user: User): PublicUser {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: user.id,
    name: typeof meta.name === "string" ? meta.name : "",
    email: user.email ?? "",
    createdAt: user.created_at ?? new Date().toISOString(),
    emailVerified: Boolean(user.email_confirmed_at ?? user.confirmed_at),
  };
}

/**
 * Supabase's messages are written for developers. These are the handful a user can
 * actually trigger, restated in the app's voice; anything unrecognised falls
 * through unchanged rather than being flattened into a useless generic.
 */
function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email or password doesn't match.";
  // GoTrue reports a custom-SMTP failure as a bare 500 and rolls the signup back,
  // so the account is NOT created and a retry will work once mail is fixed. Left
  // as "Error sending confirmation email" this reads as a bug in the app, when it
  // is a project setting only the owner can change — so name the fix.
  if (m.includes("error sending confirmation email") || m.includes("error sending email")) {
    return (
      "Your account couldn't be created because the confirmation email failed to send. " +
      "This is a Supabase setting, not your details: in the dashboard, either set " +
      "Authentication → Emails → SMTP to username `resend` with a Resend API key as the " +
      "password and a sender on a domain verified with Resend, or turn off " +
      "Authentication → Sign In / Providers → Email → “Confirm email” to skip " +
      "confirmation entirely. Then try again."
    );
  }
  if (m.includes("email not confirmed")) {
    return "Confirm your email first — check your inbox for the link we sent.";
  }
  if (m.includes("already registered") || m.includes("already been registered")) {
    return "An account already exists for that email. Try signing in instead.";
  }
  if (m.includes("for security purposes") || m.includes("rate limit") || m.includes("too many")) {
    return "Too many attempts just now. Wait a minute and try again.";
  }
  if (m.includes("password should be") || m.includes("weak password")) {
    return "Please choose a longer, less guessable password.";
  }
  if (m.includes("unable to validate email")) return "That doesn't look like an email address.";
  return message;
}

// ---------------------------------------------------------------------------
// Profile rows — display name plus the saved app state
// ---------------------------------------------------------------------------

interface ProfileRow {
  name: string | null;
  data: Record<string, unknown> | null;
}

async function readProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<ProfileRow | null> {
  const { data, error } = await supabase
    .from(PROFILES_TABLE)
    .select("name, data")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    console.error("[auth] couldn't read profile:", error.message);
    return null;
  }
  return (data as ProfileRow) ?? null;
}

/** Upsert rather than update: the row may not exist yet if the schema's trigger
 *  wasn't installed, and this way the app still works without it. */
async function writeProfile(
  supabase: SupabaseClient,
  userId: string,
  patch: { name?: string; data?: Record<string, unknown> },
): Promise<boolean> {
  const { error } = await supabase
    .from(PROFILES_TABLE)
    .upsert({ id: userId, ...patch }, { onConflict: "id" });
  if (error) {
    console.error("[auth] couldn't save profile:", error.message);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export async function createAccount(input: {
  name: string;
  email: string;
  password: string;
  data?: Record<string, unknown>;
  redirectTo?: string;
}): Promise<
  | { ok: true; user: PublicUser; signedIn: boolean; sentEmail: boolean }
  | { ok: false; error: string }
> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();

  // Validate here as well as at the server, so the copy matches the rest of the app.
  const emailErr = emailProblem(email);
  if (emailErr) return { ok: false, error: emailErr };
  const pwErr = passwordProblem(input.password);
  if (pwErr) return { ok: false, error: pwErr };
  if (!name) return { ok: false, error: "Please enter your name." };

  const supabase = await fromCookies();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: {
      data: { name },
      emailRedirectTo: input.redirectTo,
    },
  });

  if (error) return { ok: false, error: friendly(error.message) };
  if (!data.user) return { ok: false, error: "Supabase didn't return an account. Try again." };

  // With email confirmation on, Supabase answers a duplicate signup with a decoy
  // user carrying no identities, rather than admitting the address is taken. Say
  // the useful thing — the person in front of us is almost always the owner.
  if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      ok: false,
      error: "An account already exists for that email. Try signing in instead.",
    };
  }

  const signedIn = Boolean(data.session);

  // Only possible while a session exists. When confirmation is required there
  // isn't one yet — the plan stays in localStorage and syncs on first sign-in.
  if (signedIn && input.data && Object.keys(input.data).length > 0) {
    await writeProfile(supabase, data.user.id, { name, data: input.data });
  }

  return { ok: true, user: publicOf(data.user), signedIn, sentEmail: !signedIn };
}

export async function authenticate(
  email: string,
  password: string,
): Promise<{ ok: true; user: PublicUser } | { ok: false; error: string }> {
  const supabase = await fromCookies();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  if (!data.user) return { ok: false, error: "Email or password doesn't match." };
  return { ok: true, user: publicOf(data.user) };
}

export async function currentSession(): Promise<{
  user: PublicUser;
  data: Record<string, unknown>;
} | null> {
  const supabase = await fromCookies();
  // getUser revalidates against Supabase; getSession would trust the cookie as-is.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const profile = await readProfile(supabase, data.user.id);
  const user = publicOf(data.user);
  // The profile row is the better source for the name once it's been edited.
  if (profile?.name) user.name = profile.name;
  return { user, data: profile?.data ?? {} };
}

export async function endSession(): Promise<void> {
  const supabase = await fromCookies();
  await supabase.auth.signOut();
}

export async function saveUserData(data: Record<string, unknown>): Promise<boolean> {
  const supabase = await fromCookies();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;

  const existing = await readProfile(supabase, auth.user.id);
  const merged = { ...(existing?.data ?? {}), ...data };
  const meta = (auth.user.user_metadata ?? {}) as Record<string, unknown>;
  return writeProfile(supabase, auth.user.id, {
    name: existing?.name ?? (typeof meta.name === "string" ? meta.name : ""),
    data: merged,
  });
}

/**
 * Supabase's own password update doesn't ask for the current password, which would
 * turn any stolen session into a permanent account takeover. So re-authenticate
 * first — on a sessionless client, so a wrong guess can't disturb the live session.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await fromCookies();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user?.email) return { ok: false, error: "You're not signed in." };

  const problem = passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };

  const check = await anonymous().auth.signInWithPassword({
    email: auth.user.email,
    password: currentPassword,
  });
  if (check.error) return { ok: false, error: "That's not your current password." };

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) return { ok: false, error: friendly(error.message) };

  // Honour the promise the UI makes: every other device has to sign in again.
  await supabase.auth.signOut({ scope: "others" });
  return { ok: true };
}

/**
 * Erases the account. The profile row goes via the user's own session, which is all
 * row-level security allows; removing the auth record itself is an admin-only
 * operation, so without the secret key the login survives and we say so.
 */
export async function deleteAccount(): Promise<{ ok: boolean; note?: string }> {
  const supabase = await fromCookies();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false };

  const userId = auth.user.id;
  const { error: rowError } = await supabase.from(PROFILES_TABLE).delete().eq("id", userId);
  if (rowError) console.error("[auth] couldn't delete profile row:", rowError.message);

  const service = admin();
  let note: string | undefined;
  if (service) {
    const { error } = await service.auth.admin.deleteUser(userId);
    if (error) {
      console.error("[auth] couldn't delete auth user:", error.message);
      note = "Your saved data was erased, but the login record couldn't be removed.";
    }
  } else {
    note =
      "Your saved data was erased. The login itself needs SUPABASE_SECRET_KEY to " +
      "remove — set it, or delete the user from the Supabase dashboard.";
  }

  await supabase.auth.signOut();
  return { ok: true, note };
}

// ---------------------------------------------------------------------------
// Email confirmation
// ---------------------------------------------------------------------------

export async function verifyEmailToken(
  params: VerifyParams,
): Promise<{ outcome: VerifyOutcome; user?: PublicUser }> {
  // Supabase reports a dead link on the URL rather than in a response body.
  if (params.error || params.errorCode) {
    const code = `${params.errorCode ?? ""} ${params.error ?? ""}`.toLowerCase();
    return { outcome: code.includes("expired") ? "expired" : "invalid" };
  }

  const supabase = await fromCookies();

  if (params.tokenHash) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: params.tokenHash,
      // "email" covers both the signup confirmation and an address change.
      type: (params.type as "email" | "signup" | "recovery") || "email",
    });
    if (error) {
      const m = error.message.toLowerCase();
      if (m.includes("expired")) return { outcome: "expired" };
      // A second click on a link that already worked is ordinary, not an error —
      // if this browser is signed in and confirmed, say so plainly.
      const already = await confirmedUser(supabase);
      if (already) return { outcome: "already", user: already };
      return { outcome: "invalid" };
    }
    if (data.user) return { outcome: "verified", user: publicOf(data.user) };
    return { outcome: "invalid" };
  }

  if (params.code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
    if (error) {
      const already = await confirmedUser(supabase);
      if (already) return { outcome: "already", user: already };
      return { outcome: error.message.toLowerCase().includes("expired") ? "expired" : "invalid" };
    }
    if (data.user) return { outcome: "verified", user: publicOf(data.user) };
  }

  const already = await confirmedUser(supabase);
  if (already) return { outcome: "already", user: already };
  return { outcome: "invalid" };
}

async function confirmedUser(supabase: SupabaseClient): Promise<PublicUser | undefined> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return undefined;
  const user = publicOf(data.user);
  return user.emailVerified ? user : undefined;
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

/**
 * Asks Supabase to email a reset link.
 *
 * Always reports success. Supabase itself declines to say whether an address is
 * registered, and repeating that distinction back to the caller would leak it —
 * the form has to look identical either way.
 */
export async function requestPasswordReset(
  email: string,
  redirectTo?: string,
): Promise<{ ok: boolean }> {
  const trimmed = email.trim().toLowerCase();
  if (emailProblem(trimmed)) return { ok: false };
  const { error } = await anonymous().auth.resetPasswordForEmail(trimmed, { redirectTo });
  if (error) console.warn("[auth] password reset:", error.message);
  return { ok: !error };
}

/**
 * Mints a recovery token without sending anything, so this app can mail the link.
 *
 * Needed because `resetPasswordForEmail` hands delivery to Supabase's own mailer,
 * and that mailer is whatever the project happens to have configured — here, a
 * project whose SMTP was never set up, so every reset request succeeded and no mail
 * ever arrived. The admin API returns the same `token_hash` the email template
 * would have embedded, which `completePasswordReset` already knows how to redeem,
 * so nothing downstream changes: only who puts the message in the post.
 *
 * Null when the secret key is missing (nothing to sign with) or the address has no
 * account — the caller must not distinguish those two for the user.
 */
export async function recoveryToken(
  email: string,
  redirectTo?: string,
): Promise<{ token: string; name: string; email: string } | null> {
  const service = admin();
  if (!service) return null;

  const trimmed = email.trim().toLowerCase();
  if (emailProblem(trimmed)) return null;

  const { data, error } = await service.auth.admin.generateLink({
    type: "recovery",
    email: trimmed,
    options: redirectTo ? { redirectTo } : undefined,
  });
  if (error || !data?.properties?.hashed_token) {
    if (error) console.warn("[auth] couldn't mint a recovery link:", error.message);
    return null;
  }

  const meta = (data.user?.user_metadata ?? {}) as Record<string, unknown>;
  return {
    token: data.properties.hashed_token,
    name: typeof meta.name === "string" ? meta.name : "",
    email: data.user?.email ?? trimmed,
  };
}

/**
 * Completes a reset: turns whatever the link carried into a session, sets the new
 * password, then signs every device out.
 *
 * The three branches exist because Supabase's recovery link has three shapes and the
 * project's own settings decide which one arrives. This used to assume PKCE and call
 * `exchangeCodeForSession` on everything — including the implicit flow's
 * `access_token`, which is not an authorization code and can only fail. Every reset
 * therefore died on "that link is invalid or has already been used", on a link that
 * was neither.
 */
export async function completePasswordReset(
  params: {
    code?: string;
    tokenHash?: string;
    type?: string;
    accessToken?: string;
    refreshToken?: string;
    error?: string;
    errorCode?: string;
  },
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const problem = passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };

  // Supabase puts link failures on the URL, so a dead link reaches us as params
  // rather than as a failed call. Report what it actually said.
  if (params.error || params.errorCode) {
    const code = `${params.errorCode ?? ""} ${params.error ?? ""}`.toLowerCase();
    return {
      ok: false,
      error: code.includes("expired")
        ? "That reset link has expired. Request a fresh one and it'll work."
        : "That reset link is no longer valid. Request a fresh one and it'll work.",
    };
  }

  const supabase = await fromCookies();
  const established = await establishRecoverySession(supabase, params);
  if (!established.ok) return established;

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) return { ok: false, error: friendly(error.message) };

  // Global, not "others": the success screen promises every device is signed out,
  // and the recovery session just minted above is one of them.
  await supabase.auth.signOut();
  return { ok: true };
}

/** Turns a recovery link's credentials into a live session, whichever shape it used. */
async function establishRecoverySession(
  supabase: SupabaseClient,
  params: {
    code?: string;
    tokenHash?: string;
    type?: string;
    accessToken?: string;
    refreshToken?: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const failures: string[] = [];

  // Implicit flow — what `resetPasswordForEmail` on a sessionless client produces.
  if (params.accessToken && params.refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: params.accessToken,
      refresh_token: params.refreshToken,
    });
    if (!error) return { ok: true };
    failures.push(error.message);
  }

  // OTP hash — the `{{ .TokenHash }}` email template. Needs no PKCE verifier.
  if (params.tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: params.tokenHash,
      type: (params.type as "recovery" | "email") || "recovery",
    });
    if (!error) return { ok: true };
    failures.push(error.message);
  }

  // PKCE. Only completes when the verifier cookie was written by this browser.
  if (params.code) {
    const { error } = await supabase.auth.exchangeCodeForSession(params.code);
    if (!error) return { ok: true };
    failures.push(error.message);
  }

  if (failures.length === 0) {
    return { ok: false, error: "That reset link is missing its token. Request a fresh one." };
  }

  const joined = failures.join(" ").toLowerCase();
  if (joined.includes("expired")) {
    return { ok: false, error: "That reset link has expired. Request a fresh one." };
  }
  return { ok: false, error: "That reset link is invalid or has already been used." };
}

/** Asks Supabase to send another confirmation email. */
export async function resendVerification(
  email: string,
  redirectTo?: string,
): Promise<{ ok: boolean }> {
  const trimmed = email.trim().toLowerCase();
  if (emailProblem(trimmed)) return { ok: false };

  const { error } = await anonymous().auth.resend({
    type: "signup",
    email: trimmed,
    options: { emailRedirectTo: redirectTo },
  });
  // Never distinguish "no such account" from "sent" to the caller — that would
  // turn this endpoint into a way to test which addresses are registered.
  if (error) console.warn("[auth] resend confirmation:", error.message);
  return { ok: !error };
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function userRoster(): Promise<RosterRow[]> {
  const service = admin();
  if (!service) return [];

  const rows: RosterRow[] = [];
  // listUsers is paginated; walk it so a full class roster comes back, not page 1.
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) {
      console.error("[auth] couldn't list users:", error.message);
      break;
    }
    for (const u of data.users) {
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      const confirmed = u.email_confirmed_at ?? u.confirmed_at ?? "";
      rows.push({
        name: typeof meta.name === "string" ? meta.name : "",
        email: u.email ?? "",
        createdAt: u.created_at ?? "",
        emailVerified: Boolean(confirmed),
        verifiedAt: confirmed || "",
        // Every account here is created with a password; an OAuth-only user
        // would show up with a non-email identity instead.
        hasPassword: (u.identities ?? []).some((i) => i.provider === "email"),
      });
    }
    if (data.users.length < 1000) break;
  }

  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function rosterAvailable(): boolean {
  return supabaseAdminConfigured();
}
