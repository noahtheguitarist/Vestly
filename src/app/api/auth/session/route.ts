import { NextResponse } from "next/server";
import { currentSession, endSession, saveUserData } from "@/lib/auth/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Who am I, and what state is saved against my account? */
export async function GET() {
  const session = await currentSession();
  if (!session) return NextResponse.json({ user: null });
  return NextResponse.json({ user: session.user, data: session.data });
}

/** Persist the user's app state against their account. */
export async function PUT(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const ok = await saveUserData(body);
  return NextResponse.json({ ok }, { status: ok ? 200 : 401 });
}

/** Sign out. */
export async function DELETE() {
  await endSession();
  return NextResponse.json({ ok: true });
}
