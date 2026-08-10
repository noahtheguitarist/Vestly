// Types and validation shared by both account backends (Supabase and the local
// file store), so the two stay interchangeable behind `store.ts`.

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  emailVerified: boolean;
}

/** Roster for the admin export. Deliberately carries no credential material. */
export interface RosterRow {
  name: string;
  email: string;
  createdAt: string;
  emailVerified: boolean;
  verifiedAt: string;
  hasPassword: boolean;
}

export type VerifyOutcome = "verified" | "already" | "expired" | "invalid";

/** Params lifted off the confirmation link, whichever backend minted it. */
export interface VerifyParams {
  /** Local file-store token (`?token=`). */
  token?: string;
  /** Supabase one-time-token hash (`?token_hash=`), paired with `type`. */
  tokenHash?: string;
  type?: string;
  /** Supabase PKCE authorization code (`?code=`). */
  code?: string;
  /** Supabase reports failures on the link itself rather than in the body. */
  error?: string;
  errorCode?: string;
}

/**
 * Everything a reset link can carry, because Supabase has three link shapes and
 * which one arrives depends on project settings we don't control.
 *
 *   implicit    `#access_token=…&refresh_token=…&type=recovery`
 *   OTP hash    `?token_hash=…&type=recovery`
 *   PKCE        `?code=…`
 *
 * The implicit pair is what this app actually produces today — the reset email is
 * requested with a sessionless `createClient`, whose default flow is implicit — so
 * it is the shape that must work, not an edge case. Handling all three costs a few
 * branches and makes the flow survive a project-settings change.
 */
export interface ResetParams {
  /** Local file-store token (`?token=`). */
  token?: string;
  /** Supabase PKCE authorization code (`?code=`). */
  code?: string;
  /** Supabase one-time-token hash, paired with `type=recovery`. */
  tokenHash?: string;
  type?: string;
  /** Supabase implicit-flow session, delivered in the URL fragment. */
  accessToken?: string;
  refreshToken?: string;
  /** Supabase reports a dead link on the URL rather than in a response body. */
  error?: string;
  errorCode?: string;
  newPassword: string;
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters.";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password needs at least one letter and one number.";
  }
  return null;
}

export function emailProblem(email: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return "That doesn't look like an email address.";
  }
  return null;
}
