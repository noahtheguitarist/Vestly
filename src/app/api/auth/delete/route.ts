import { NextResponse } from "next/server";
import { deleteAccount } from "@/lib/auth/store";

export const runtime = "nodejs";

/** Permanently deletes the signed-in account. The client clears local state too. */
export async function POST() {
  const { ok, note } = await deleteAccount();
  return NextResponse.json({ ok, note });
}
