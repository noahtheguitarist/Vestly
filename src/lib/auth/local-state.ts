"use client";

// Bridges the browser's localStorage stores and the server-side account record.
//
// The app reads its state from localStorage (fast, synchronous, works offline) and
// the account is the durable copy. Which of the two wins is decided by a version
// stamp rather than by which code path happens to run first.
//
// That stamp exists because of a data-loss bug worth remembering: the app gate
// pulled the account's saved state down over localStorage on every load, while
// nothing pushed ordinary edits back up. Investing, adding a goal or letting the
// bot trade all worked — until the next full page load restored the empty copy
// saved at signup and silently threw the lot away. Now every write bumps a local
// version and schedules a push, and a pull only happens when the account's copy is
// genuinely newer than this browser's.

/** Every localStorage key that belongs to the user's account. */
export const SYNCED_KEYS = [
  "ia-financial-intake",
  "ia-user-profile",
  "ia-portfolio",
  "ia-plan",
  "ia-daytrading",
  "ia-daytrading-book",
  "ia-goals",
  "ia-watchlist",
  "ia-value-history",
  "ia-contributions",
  "ia-daytrading-automate",
] as const;

export const LAST_SEEN_KEY = "ia-last-seen";
/** When this browser's copy last changed, as epoch ms. */
const VERSION_KEY = "ia-state-version";
/** The field the version travels in inside the account blob. */
const VERSION_FIELD = "__version";

function readVersion(): number {
  try {
    return Number(localStorage.getItem(VERSION_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeVersion(v: number): void {
  try {
    localStorage.setItem(VERSION_KEY, String(v));
  } catch {
    /* non-critical */
  }
}

export function collectLocalState(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof window === "undefined") return out;
  for (const key of SYNCED_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      // Not everything synced is JSON — the contributions ledger is a bare number
      // and the automate switch is a bare string. Those round-trip as strings.
      try {
        out[key] = JSON.parse(raw);
      } catch {
        out[key] = raw;
      }
    } catch {
      // An unreadable key is skipped rather than failing the whole sync.
    }
  }
  out[VERSION_FIELD] = readVersion();
  return out;
}

export function applyLocalState(opts: {
  profileName?: string;
  profileEmail?: string;
  saved?: Record<string, unknown> | null;
}): void {
  if (typeof window === "undefined") return;

  if (opts.saved) {
    for (const [key, value] of Object.entries(opts.saved)) {
      if (!(SYNCED_KEYS as readonly string[]).includes(key)) continue;
      try {
        localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
      } catch {
        /* quota or private mode — non-fatal */
      }
    }
    // Adopt the account's version so this browser doesn't immediately push the
    // data it just pulled back up as if it were newer.
    writeVersion(Number(opts.saved[VERSION_FIELD]) || Date.now());
  }

  // Stamp the signed-in identity onto the profile the UI reads.
  if (opts.profileName || opts.profileEmail) {
    try {
      const raw = localStorage.getItem("ia-user-profile");
      const profile = raw ? JSON.parse(raw) : {};
      localStorage.setItem(
        "ia-user-profile",
        JSON.stringify({
          ...profile,
          name: opts.profileName ?? profile.name ?? "",
          email: opts.profileEmail ?? profile.email ?? "",
          onboardingComplete: true,
        }),
      );
    } catch {
      /* non-fatal */
    }
  }

  touchLastSeen();
}

/**
 * Reconciles this browser against the account on app load.
 *
 * Last write wins, by version: the account's copy is only allowed to overwrite
 * localStorage when it is genuinely newer. Otherwise this browser's state is the
 * newer one and gets pushed up instead.
 */
export function reconcileWithAccount(saved: Record<string, unknown> | null): void {
  if (typeof window === "undefined") return;

  const remoteVersion = Number(saved?.[VERSION_FIELD]) || 0;
  const localVersion = readVersion();
  const hasRemote = Boolean(saved && Object.keys(saved).length > 0);
  // A browser that has never written state has nothing to lose and everything to
  // gain from the account's copy. This also covers accounts saved before versions
  // existed, whose remote version reads as 0 and would otherwise never win.
  const localIsEmpty = localVersion === 0 && !localStorage.getItem("ia-portfolio");

  if (hasRemote && (remoteVersion > localVersion || localIsEmpty)) {
    applyLocalState({ saved });
    return;
  }

  touchLastSeen();
  // This browser is level or ahead. Push, so a second device sees these changes.
  if (localVersion > remoteVersion) syncToAccount();
}

export function touchLastSeen(): void {
  try {
    localStorage.setItem(LAST_SEEN_KEY, String(Date.now()));
  } catch {
    /* non-critical */
  }
}

/** True when the browser hasn't been used for Vestly in over a week. */
export function awayForOverAWeek(): boolean {
  try {
    const raw = localStorage.getItem(LAST_SEEN_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) > 7 * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

let pending: ReturnType<typeof setTimeout> | null = null;

/**
 * Records that this browser's state has changed, and schedules a push.
 *
 * Called from every store that writes to localStorage. Debounced because the
 * day-trading engine can book several changes a second and each one does not
 * deserve its own request.
 */
export function markLocalChange(): void {
  if (typeof window === "undefined") return;
  writeVersion(Date.now());
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = null;
    syncToAccount();
  }, 1_500);
}

/** Fire-and-forget push of the current local state to the account. */
export function syncToAccount(): void {
  if (typeof window === "undefined") return;
  void fetch("/api/auth/session", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(collectLocalState()),
  }).catch(() => {
    /* offline or signed out — local state is still intact */
  });
}
