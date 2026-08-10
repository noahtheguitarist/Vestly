// Supabase clients, one per trust level.
//
// Three of them exist because they carry very different authority:
//
//   fromCookies()  the signed-in user, read out of the request's cookies. Every
//                  query runs as that user, so row-level security is what keeps
//                  one account's data away from another's.
//   anonymous()    no session, and none is written back to the cookie jar. Used
//                  for the checks that must not disturb the caller's own login,
//                  such as re-authenticating before a password change.
//   admin()        the secret key. Bypasses row-level security entirely, so it is
//                  reached for only where there is no alternative (the roster
//                  export and erasing an auth record) and is null when unset.
import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Read statically so Next can inline the NEXT_PUBLIC_ values at build time.
const URL_ = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
const ANON_KEY = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  ""
).trim();
const SECRET_KEY = (
  process.env.SUPABASE_SECRET_KEY ??
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  ""
).trim();

/** True once the project URL and publishable key are both present. */
export function supabaseConfigured(): boolean {
  return Boolean(URL_ && ANON_KEY);
}

/** True when the secret key is also set, unlocking the admin-only operations. */
export function supabaseAdminConfigured(): boolean {
  return supabaseConfigured() && Boolean(SECRET_KEY);
}

export const PROFILES_TABLE = "profiles";

/**
 * A client bound to this request's cookies. Sign-in, refresh and sign-out all
 * write their tokens straight back into the jar, so the session survives the
 * response without any cookie handling of our own.
 */
export async function fromCookies(): Promise<SupabaseClient> {
  const jar = await cookies();
  return createServerClient(URL_, ANON_KEY, {
    cookies: {
      getAll() {
        return jar.getAll();
      },
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) jar.set(name, value, options);
        } catch {
          // Server Components get a read-only jar. Harmless: every route that
          // actually needs to persist a refreshed token is a Route Handler.
        }
      },
    },
  });
}

/** A sessionless client. Nothing it does touches the caller's cookies. */
export function anonymous(): SupabaseClient {
  return createClient(URL_, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** The service-role client, or null when SUPABASE_SECRET_KEY isn't set. */
export function admin(): SupabaseClient | null {
  if (!SECRET_KEY) return null;
  return createClient(URL_, SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
