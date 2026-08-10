import { NextResponse } from "next/server";
import { requestPasswordReset } from "@/lib/auth/store";
import { passwordResetEmail, sendMail } from "@/lib/email/send";
import { appOrigin, resetUrlFor } from "@/lib/email/links";

export const runtime = "nodejs";

/**
 * Starts a password reset.
 *
 * Always answers `{ ok: true }`, whatever happened. A form that says "no account
 * with that email" is a way for anyone to test which addresses are registered
 * here, and this endpoint takes an unauthenticated email address from the open
 * internet. The user-facing copy is written to match: "if that address has an
 * account, a link is on its way".
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = (body.email ?? "").trim();

  if (!email) return NextResponse.json({ ok: true });

  const result = await requestPasswordReset(email, `${appOrigin(request)}/reset`);

  // Supabase mails its own link. The file store hands the token back for us to send.
  if (result.ok && result.sendOurselves) {
    await sendMail(
      passwordResetEmail(result.name, result.email, resetUrlFor(request, result.token)),
    );
  }

  return NextResponse.json({ ok: true });
}
