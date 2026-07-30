import { redirect } from "next/navigation";

export default function RootPage() {
  // Day trading is the main feature — land there. The gate bounces new users to onboarding.
  redirect("/trade");
}
