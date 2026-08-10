import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth/store";

export const dynamic = "force-dynamic";

/**
 * Signed-in users land on the combined dashboard; everyone else starts at
 * onboarding and builds a plan before an account is created.
 */
export default async function RootPage() {
  const session = await currentSession();
  redirect(session ? "/dashboard" : "/onboarding");
}
