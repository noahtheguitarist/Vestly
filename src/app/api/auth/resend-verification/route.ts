import { NextResponse } from "next/server";
import { resendVerification } from "@/lib/auth/store";
import { sendMail, verificationEmail } from "@/lib/email/send";
import { appOrigin, verifyUrlFor } from "@/lib/email/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Issues a fresh confirmation link, for an email that never arrived or has expired. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = (body.email ?? "").trim();

  const result = await resendVerification(email, `${appOrigin(request)}/api/auth/verify`);

  // Deliberately vague either way: a precise answer here would reveal which
  // addresses are registered to anyone who can hit this endpoint.
  if (!result.ok) return NextResponse.json({ ok: true, sent: false });

  // Supabase mails the link itself; the local store hands us a token to mail.
  if (!result.sendOurselves) return NextResponse.json({ ok: true, sent: true });

  const mail = await sendMail(
    verificationEmail(result.name, result.email, verifyUrlFor(request, result.token)),
  );
  return NextResponse.json({ ok: true, sent: true, email: mail });
}
