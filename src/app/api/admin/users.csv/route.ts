import { rosterAvailable, userRoster } from "@/lib/auth/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Signup roster as CSV, for importing into Google Sheets (File > Import > Upload).
 *
 * There is deliberately no password column. Passwords are stretched with scrypt and
 * only the salt and derived hash are ever stored, so the plaintext genuinely cannot
 * be recovered — and re-introducing it just to fill a spreadsheet column would turn
 * a shareable file into a credential dump. `password_set` records that a valid
 * credential exists without revealing anything about it.
 */

/** RFC 4180 quoting: wrap in quotes and double any embedded quote. Without this a
 *  name containing a comma silently shifts every later column by one. */
function csvCell(value: string | boolean): string {
  const s = typeof value === "boolean" ? (value ? "yes" : "no") : value;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function GET() {
  // Listing every account is an admin-only read. On Supabase that needs the secret
  // key; say so rather than handing back a plausible-looking empty roster.
  if (!rosterAvailable()) {
    return new Response(
      "Set SUPABASE_SECRET_KEY in .env.local to export the roster. " +
        "Supabase dashboard -> Project Settings -> API -> secret key.\n",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  const rows = await userRoster();

  const header = [
    "name",
    "email",
    "signed_up_at",
    "email_verified",
    "verified_at",
    "password_set",
  ];

  const lines = [
    header.join(","),
    ...rows.map((r) =>
      [
        csvCell(r.name),
        csvCell(r.email),
        csvCell(r.createdAt),
        csvCell(r.emailVerified),
        csvCell(r.verifiedAt),
        csvCell(r.hasPassword),
      ].join(","),
    ),
  ];

  // Leading BOM so Excel and Sheets both read UTF-8 names correctly on import.
  const body = "﻿" + lines.join("\r\n") + "\r\n";

  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vestly-users.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
