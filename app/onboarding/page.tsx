import { redirect } from "next/navigation";
import {
  loadOnboardingState,
  onboardingEntryPath,
} from "@/server/onboarding/onboarding-routes";

/** `/onboarding` — sends the user to the step their domain state calls for. */
export default async function OnboardingEntryPage() {
  redirect(onboardingEntryPath(await loadOnboardingState()));
}
