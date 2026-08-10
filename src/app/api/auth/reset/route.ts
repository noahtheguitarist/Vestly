import { NextResponse } from "next/server";
import { completePasswordReset } from "@/lib/auth/store";
import type { ResetParams } from "@/lib/auth/store";

export const runtime = "nodejs";

/**
 * Sets a new password from a reset link.
 *
 * The body carries whichever credential the link happened to include — see
 * `ResetParams`. The reset page reads the URL fragment as well as the query string,
 * because Supabase's implicit flow puts the session there and a fragment never
 * reaches the server on its own.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Partial<ResetParams>;

  const result = await completePasswordReset({
    token: body.token,
    code: body.code,
    tokenHash: body.tokenHash,
    type: body.type,
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    error: body.error,
    errorCode: body.errorCode,
    newPassword: body.newPassword ?? "",
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
