import type { ReactNode } from "react";
import { requireOnboardingFlow } from "@/server/onboarding/onboarding-routes";

/**
 * Setup-flow gate (welcome, location, product): unauthenticated → /login,
 * complete / notApplicable → /workspace. Step-level redirects live in each
 * page because a layout cannot see which child it is rendering.
 *
 * Routing only — store creation and first-product writes are authorized by
 * their own API / domain services.
 */
export default async function OnboardingFlowLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireOnboardingFlow();
  return children;
}
