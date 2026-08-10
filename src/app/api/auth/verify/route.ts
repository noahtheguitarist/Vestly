import { NextResponse } from "next/server";
import { verifyEmail } from "@/lib/auth/store";
import { appOrigin } from "@/lib/email/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The target of the "Confirm my email" button.
 *
 * Redirects to a real page rather than returning JSON — this URL is opened by a
 * human in a mail client, and a raw JSON body is a bewildering thing to land on.
 * The outcome travels as a query param so the page can explain what happened.
 *
 * Three link shapes land here, because the confirmation may have been minted by
 * either backend: `token` from the local store, and `token_hash` or `code` from
 * Supabase depending on which email template the project uses.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const { outcome, user } = await verifyEmail({
    token: searchParams.get("token") ?? undefined,
    tokenHash: searchParams.get("token_hash") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    code: searchParams.get("code") ?? undefined,
    error: searchParams.get("error_description") ?? searchParams.get("error") ?? undefined,
    errorCode: searchParams.get("error_code") ?? undefined,
  });

  const target = new URL("/verify", appOrigin(request));
  target.searchParams.set("status", outcome);
  if (user?.email) target.searchParams.set("email", user.email);

  return NextResponse.redirect(target, { status: 303 });
}
