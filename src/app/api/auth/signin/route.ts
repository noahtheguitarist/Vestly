import { NextResponse } from "next/server";
import { authenticate } from "@/lib/auth/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: string; password?: string };
  const result = await authenticate(body.email ?? "", body.password ?? "");

  // The session cookie is written by the store, since only it knows what the
  // active backend put in it.
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  return NextResponse.json({ user: result.user });
}
