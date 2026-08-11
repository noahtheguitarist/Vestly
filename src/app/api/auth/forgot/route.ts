import { NextResponse } from "next/server";
import { accountBackend, requestPasswordReset } from "@/lib/auth/store";
import { mailerStatus, passwordResetEmail, sendMail } from "@/lib/email/send";
import { appOrigin } from "@/lib/email/links";

export const runtime = "nodejs";

/**
 * Starts a password reset.
 *
 * Always answers `{ ok: true }`, whatever happened to the address. A form that
 * says "no account with that email" is a way for anyone to test which addresses
 * are registered here, and this endpoint takes an unauthenticated email address
 * from the open internet. The user-facing copy is written to match: "if that
 * address has an account, a link is on its way".
 *
 * `delivery` is the one thing it does report, because it describes the server's
 * mail configuration rather than the address: whether anything can be sent at all,
 * and by whom. Without it the confirmation screen promised an email even on a
 * deployment with no mail provider, which is how a permanently broken reset flow
 * looked exactly like a working one.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = (body.email ?? "").trim();

  // Supabase mails its own link when we can't; the file store and the admin path
  // both hand the URL back for us to send through Resend.
  const mailer = mailerStatus();
  const delivery =
    mailer === "ready"
      ? "sent"
      : mailer === "testing"
        ? "testing"
        : accountBackend() === "supabase"
          ? "upstream"
          : "unconfigured";

  if (!email) return NextResponse.json({ ok: true, delivery });

  const result = await requestPasswordReset(email, `${appOrigin(request)}/reset`);

  if (result.ok && result.sendOurselves) {
    const mail = await sendMail(
      passwordResetEmail(result.name, result.email, result.resetUrl),
    );
    if (!mail.delivered) {
      console.error(`[auth] reset email not delivered: ${mail.error ?? mail.via}`);
    }
  }

  return NextResponse.json({ ok: true, delivery });
}
