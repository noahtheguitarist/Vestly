import { NextResponse } from "next/server";
import { createAccount } from "@/lib/auth/store";
import { sendMail, verificationEmail } from "@/lib/email/send";
import { appOrigin, verifyUrlFor } from "@/lib/email/links";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    email?: string;
    password?: string;
    data?: Record<string, unknown>;
  };

  const result = await createAccount({
    name: body.name ?? "",
    email: body.email ?? "",
    password: body.password ?? "",
    data: body.data,
    // Where Supabase should send the user once they click "confirm".
    redirectTo: `${appOrigin(request)}/api/auth/verify`,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  // Supabase mails its own confirmation; the local store leaves that to us. The
  // account exists whether or not the mail goes out, so a failure here is reported
  // alongside the success rather than failing the signup.
  const mail = result.verifyToken
    ? await sendMail(
        verificationEmail(
          result.user.name,
          result.user.email,
          verifyUrlFor(request, result.verifyToken),
        ),
      )
    : null;

  return NextResponse.json({ user: result.user, signedIn: result.signedIn, email: mail });
}
