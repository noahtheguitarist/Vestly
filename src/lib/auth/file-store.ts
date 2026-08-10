// File-backed account store for the prototype.
//
// Passwords are never stored or logged in plaintext — each one is stretched with
// scrypt against a per-user random salt, and only the salt + derived hash are
// written to disk. Verification is a constant-time comparison. This is the same
// shape a real backend would use; swapping the JSON file for Postgres later touches
// only this module.
import "server-only";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";
import { emailProblem, passwordProblem } from "./shared";
import type { PublicUser, RosterRow, VerifyOutcome } from "./shared";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const DATA_DIR = path.join(process.cwd(), ".data");
const DB_PATH = path.join(DATA_DIR, "accounts.json");

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // a week — matches the re-auth rule

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  /** Set once the user clicks the link in their confirmation email. */
  emailVerified: boolean;
  verifiedAt?: string;
  /** Single-use token from the confirmation email. Cleared once redeemed. */
  verifyToken?: string;
  verifyTokenExpiresAt?: number;
  /**
   * The token that was actually redeemed. Kept ONLY so a second click on the same
   * link can be recognised and answered with "already confirmed" instead of an
   * alarming "we couldn't read that link" — double-clicking an email link is
   * completely normal. It confers no access on its own: it is only ever compared
   * against an account that is already verified.
   */
  redeemedVerifyToken?: string;
  /** Single-use token from a "forgot password" email. Cleared once redeemed. */
  resetToken?: string;
  resetTokenExpiresAt?: number;
  /** The user's whole app state — intake, profile, plan, portfolio, day-trading book. */
  data: Record<string, unknown>;
}

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // a day
/** Reset links live an hour, not a day: a password reset is a stronger capability
 *  than a confirmation, so it gets a shorter window to be stolen in. */
const RESET_TTL_MS = 60 * 60 * 1000;

interface Session {
  userId: string;
  createdAt: number;
  lastSeenAt: number;
}

interface Db {
  users: Record<string, StoredUser>; // keyed by lowercased email
  sessions: Record<string, Session>;
}

const EMPTY: Db = { users: {}, sessions: {} };

let cache: Db | null = null;
/** Serializes writes so two concurrent signups can't clobber each other. */
let writeChain: Promise<unknown> = Promise.resolve();

async function load(): Promise<Db> {
  if (cache) return cache;
  try {
    const raw = await readFile(DB_PATH, "utf8");
    cache = { ...EMPTY, ...(JSON.parse(raw) as Db) };
  } catch {
    cache = structuredClone(EMPTY);
  }
  return cache;
}

async function persist(): Promise<void> {
  const db = cache;
  if (!db) return;
  writeChain = writeChain.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    await writeFile(DB_PATH, JSON.stringify(db, null, 2), "utf8");
  });
  await writeChain;
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

async function hashPassword(password: string, salt: Buffer): Promise<string> {
  const derived = await scrypt(password, salt, 64);
  return derived.toString("hex");
}

async function verifyPassword(password: string, user: StoredUser): Promise<boolean> {
  const salt = Buffer.from(user.salt, "hex");
  const derived = await scrypt(password, salt, 64);
  const stored = Buffer.from(user.passwordHash, "hex");
  if (stored.length !== derived.length) return false;
  return timingSafeEqual(derived, stored);
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

function publicOf(u: StoredUser): PublicUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    createdAt: u.createdAt,
    // Older records predate the field; absent means "not yet confirmed".
    emailVerified: u.emailVerified === true,
  };
}

export async function createAccount(input: {
  name: string;
  email: string;
  password: string;
  data?: Record<string, unknown>;
}): Promise<
  | { ok: true; user: PublicUser; token: string; verifyToken: string }
  | { ok: false; error: string }
> {
  const db = await load();
  const key = input.email.trim().toLowerCase();

  if (db.users[key]) {
    return { ok: false, error: "An account already exists for that email. Try signing in instead." };
  }
  const emailErr = emailProblem(key);
  if (emailErr) return { ok: false, error: emailErr };
  const pwErr = passwordProblem(input.password);
  if (pwErr) return { ok: false, error: pwErr };
  if (!input.name.trim()) return { ok: false, error: "Please enter your name." };

  const salt = randomBytes(16);
  const verifyToken = randomBytes(24).toString("hex");
  const user: StoredUser = {
    id: randomBytes(9).toString("hex"),
    name: input.name.trim(),
    email: key,
    salt: salt.toString("hex"),
    passwordHash: await hashPassword(input.password, salt),
    createdAt: new Date().toISOString(),
    emailVerified: false,
    verifyToken,
    verifyTokenExpiresAt: Date.now() + VERIFY_TTL_MS,
    data: input.data ?? {},
  };
  db.users[key] = user;
  const token = newSession(db, user.id);
  await persist();
  return { ok: true, user: publicOf(user), token, verifyToken };
}

/**
 * Redeems a confirmation token. Single-use: the token is cleared on success, so a
 * link that leaks from a forwarded email can't be replayed later.
 */
export async function verifyEmailToken(
  token: string | undefined,
): Promise<{ outcome: VerifyOutcome; user?: PublicUser }> {
  if (!token) return { outcome: "invalid" };
  const db = await load();
  const user = Object.values(db.users).find((u) => u.verifyToken === token);

  if (!user) {
    // No live token matched — but a second click on an already-redeemed link is
    // ordinary behaviour, not an error, so check the redeemed tokens too.
    const redeemed = Object.values(db.users).find(
      (u) => u.redeemedVerifyToken === token && u.emailVerified,
    );
    if (redeemed) return { outcome: "already", user: publicOf(redeemed) };
    return { outcome: "invalid" };
  }
  if (user.emailVerified) return { outcome: "already", user: publicOf(user) };
  if (user.verifyTokenExpiresAt && Date.now() > user.verifyTokenExpiresAt) {
    return { outcome: "expired", user: publicOf(user) };
  }

  user.emailVerified = true;
  user.verifiedAt = new Date().toISOString();
  user.redeemedVerifyToken = user.verifyToken;
  delete user.verifyToken;
  delete user.verifyTokenExpiresAt;
  await persist();
  return { outcome: "verified", user: publicOf(user) };
}

/** Issues a fresh confirmation token, e.g. when the first email expired. */
export async function newVerifyToken(
  email: string,
): Promise<{ ok: true; token: string; name: string; email: string } | { ok: false; error: string }> {
  const db = await load();
  const user = db.users[email.trim().toLowerCase()];
  if (!user) return { ok: false, error: "No account for that email." };
  if (user.emailVerified) return { ok: false, error: "That email is already confirmed." };

  user.verifyToken = randomBytes(24).toString("hex");
  user.verifyTokenExpiresAt = Date.now() + VERIFY_TTL_MS;
  await persist();
  return { ok: true, token: user.verifyToken, name: user.name, email: user.email };
}

/** Roster for the admin export. Deliberately excludes salt and passwordHash — the
 *  credential material must never leave this module. */
export async function userRoster(): Promise<RosterRow[]> {
  const db = await load();
  return Object.values(db.users)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((u) => ({
      name: u.name,
      email: u.email,
      createdAt: u.createdAt,
      emailVerified: u.emailVerified === true,
      verifiedAt: u.verifiedAt ?? "",
      hasPassword: Boolean(u.passwordHash),
    }));
}

export async function authenticate(
  email: string,
  password: string,
): Promise<{ ok: true; user: PublicUser; token: string } | { ok: false; error: string }> {
  const db = await load();
  const user = db.users[email.trim().toLowerCase()];
  // Same message either way so this can't be used to enumerate registered emails.
  const generic = "Email or password doesn't match.";
  if (!user) return { ok: false, error: generic };
  if (!(await verifyPassword(password, user))) return { ok: false, error: generic };

  const token = newSession(db, user.id);
  await persist();
  return { ok: true, user: publicOf(user), token };
}

function newSession(db: Db, userId: string): string {
  const token = randomBytes(24).toString("hex");
  const now = Date.now();
  db.sessions[token] = { userId, createdAt: now, lastSeenAt: now };
  return token;
}

/** Resolves a session token, expiring it if the user has been away for over a week. */
export async function userForToken(
  token: string | undefined,
): Promise<{ user: PublicUser; data: Record<string, unknown> } | null> {
  if (!token) return null;
  const db = await load();
  const session = db.sessions[token];
  if (!session) return null;

  if (Date.now() - session.lastSeenAt > SESSION_TTL_MS) {
    delete db.sessions[token];
    await persist();
    return null;
  }

  const user = Object.values(db.users).find((u) => u.id === session.userId);
  if (!user) return null;

  session.lastSeenAt = Date.now();
  void persist();
  return { user: publicOf(user), data: user.data };
}

export async function endSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const db = await load();
  if (db.sessions[token]) {
    delete db.sessions[token];
    await persist();
  }
}

/** Changes a password after verifying the current one. Every other session for the
 *  account is invalidated, so a stolen session can't survive a password change. */
export async function changePassword(
  token: string | undefined,
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!token) return { ok: false, error: "You're not signed in." };
  const db = await load();
  const session = db.sessions[token];
  if (!session) return { ok: false, error: "Your session has expired — sign in again." };
  const user = Object.values(db.users).find((u) => u.id === session.userId);
  if (!user) return { ok: false, error: "Account not found." };

  if (!(await verifyPassword(currentPassword, user))) {
    return { ok: false, error: "That's not your current password." };
  }
  const problem = passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };

  const salt = randomBytes(16);
  user.salt = salt.toString("hex");
  user.passwordHash = await hashPassword(newPassword, salt);

  for (const [t, s] of Object.entries(db.sessions)) {
    if (s.userId === user.id && t !== token) delete db.sessions[t];
  }
  await persist();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

/**
 * Mints a reset token for an address.
 *
 * Returns `ok: false` for an unknown address, and the CALLER must not pass that
 * distinction on to the user — answering "no such account" here would turn the
 * forgot-password form into a way to test which emails are registered.
 */
export async function newResetToken(
  email: string,
): Promise<{ ok: true; token: string; name: string; email: string } | { ok: false }> {
  const db = await load();
  const user = Object.values(db.users).find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase(),
  );
  if (!user) return { ok: false };

  user.resetToken = randomBytes(24).toString("hex");
  user.resetTokenExpiresAt = Date.now() + RESET_TTL_MS;
  await persist();
  return { ok: true, token: user.resetToken, name: user.name, email: user.email };
}

/**
 * Sets a new password from a reset token, then signs every device out.
 *
 * Ending other sessions is the point of the flow as much as the new password is:
 * someone resetting a password they may have lost control of needs whoever else
 * was signed in to be kicked out too.
 */
export async function resetPassword(
  token: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await load();
  const user = Object.values(db.users).find((u) => u.resetToken && u.resetToken === token);
  if (!user) return { ok: false, error: "That reset link is invalid or has already been used." };
  if (user.resetTokenExpiresAt && Date.now() > user.resetTokenExpiresAt) {
    delete user.resetToken;
    delete user.resetTokenExpiresAt;
    await persist();
    return { ok: false, error: "That reset link has expired. Request a new one." };
  }

  const problem = passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };

  const salt = randomBytes(16);
  user.salt = salt.toString("hex");
  user.passwordHash = await hashPassword(newPassword, salt);
  delete user.resetToken;
  delete user.resetTokenExpiresAt;
  // A reset also confirms the address — the link only arrives if they can read it.
  user.emailVerified = true;

  for (const [t, session] of Object.entries(db.sessions)) {
    if (session.userId === user.id) delete db.sessions[t];
  }
  await persist();
  return { ok: true };
}

/** Permanently removes the account and everything stored against it. */
export async function deleteAccount(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const db = await load();
  const session = db.sessions[token];
  if (!session) return false;
  const entry = Object.entries(db.users).find(([, u]) => u.id === session.userId);
  if (!entry) return false;

  delete db.users[entry[0]];
  for (const [t, s] of Object.entries(db.sessions)) {
    if (s.userId === session.userId) delete db.sessions[t];
  }
  await persist();
  return true;
}

/** Persists the user's app state so nothing is lost between devices or sessions. */
export async function saveUserData(
  token: string | undefined,
  data: Record<string, unknown>,
): Promise<boolean> {
  if (!token) return false;
  const db = await load();
  const session = db.sessions[token];
  if (!session) return false;
  const user = Object.values(db.users).find((u) => u.id === session.userId);
  if (!user) return false;
  user.data = { ...user.data, ...data };
  await persist();
  return true;
}

export const SESSION_COOKIE = "vestly_session";
export const SESSION_MAX_AGE_SECONDS = SESSION_TTL_MS / 1000;
