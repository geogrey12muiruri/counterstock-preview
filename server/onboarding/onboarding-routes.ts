import { cache } from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/get-session";
import {
  resolveOnboardingState,
  type OnboardingState,
} from "@/server/onboarding/onboarding-eligibility";

/**
 * Onboarding navigation — maps the domain-derived OnboardingState to routes.
 * Routing only: every write is still authorized by its API / domain service.
 */

export type OnboardingFlowStep = "welcome" | "location" | "product";

type NeedsLocationState = Extract<OnboardingState, { kind: "needsLocation" }>;
type NeedsProductState = Extract<OnboardingState, { kind: "needsProduct" }>;

const WORKSPACE = "/workspace";

/** Where `/onboarding` sends the user for their current state. */
export function onboardingEntryPath(state: OnboardingState): string {
  switch (state.kind) {
    case "needsLocation":
      return "/onboarding/location";
    case "needsProduct":
      return "/onboarding/product";
    case "notApplicable":
    case "complete":
      return WORKSPACE;
  }
}

/** Redirect target for a flow step, or null when the step may render. */
export function onboardingStepRedirect(
  state: OnboardingState,
  step: OnboardingFlowStep,
): string | null {
  switch (state.kind) {
    case "needsLocation":
      return step === "product" ? "/onboarding/location" : null;
    case "needsProduct":
      return step === "product" ? null : "/onboarding/product";
    case "notApplicable":
    case "complete":
      return WORKSPACE;
  }
}

/** Redirect target for `/onboarding/ready`, or null when it may render. */
export function onboardingReadyRedirect(state: OnboardingState): string | null {
  switch (state.kind) {
    case "complete":
      return null;
    case "notApplicable":
      return WORKSPACE;
    case "needsLocation":
    case "needsProduct":
      return onboardingEntryPath(state);
  }
}

/** Session + onboarding state, shared by the layout and page of one request. */
export const loadOnboardingState = cache(
  async (): Promise<OnboardingState> => {
    const user = await getSessionUser();
    if (!user) redirect("/login");
    return resolveOnboardingState(user);
  },
);

/** Shared gate for the setup flow: only needsLocation / needsProduct stay. */
export async function requireOnboardingFlow(): Promise<OnboardingState> {
  const state = await loadOnboardingState();
  if (state.kind === "notApplicable" || state.kind === "complete") {
    redirect(WORKSPACE);
  }
  return state;
}

/** Gate for `/onboarding/ready` — renders only once onboarding is complete. */
export async function requireOnboardingReady(): Promise<OnboardingState> {
  const state = await loadOnboardingState();
  const target = onboardingReadyRedirect(state);
  if (target) redirect(target);
  return state;
}

/**
 * Gate for a flow page. Layouts cannot see which child is rendering (and render
 * concurrently with pages), so each step enforces its own redirect.
 */
export async function requireOnboardingStep(
  step: "product",
): Promise<NeedsProductState>;
export async function requireOnboardingStep(
  step: "welcome" | "location",
): Promise<NeedsLocationState>;
export async function requireOnboardingStep(
  step: OnboardingFlowStep,
): Promise<OnboardingState> {
  const state = await loadOnboardingState();
  const target = onboardingStepRedirect(state, step);
  if (target) redirect(target);
  return state;
}
