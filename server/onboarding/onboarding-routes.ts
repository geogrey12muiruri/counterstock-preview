import { cache } from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/get-session";
import {
  resolveOnboardingState,
  type OnboardingState,
} from "@/server/onboarding/onboarding-eligibility";
import { loadOnboardingStockContext } from "@/server/onboarding/stock-step";

/**
 * Onboarding navigation — maps the domain-derived OnboardingState to routes.
 * Routing only: every write is still authorized by its API / domain service.
 *
 * Stock the books is a post-product interstitial (Milestone B). It is not a
 * login trap: eligibility still becomes `complete` once a product is enabled.
 */

export type OnboardingFlowStep = "welcome" | "location" | "product";

type NeedsLocationState = Extract<OnboardingState, { kind: "needsLocation" }>;
type NeedsProductState = Extract<OnboardingState, { kind: "needsProduct" }>;
type CompleteState = Extract<OnboardingState, { kind: "complete" }>;

/** Default post-onboarding landing — Inventory ops, not warehouse admin. */
export const ONBOARDING_WORKSPACE_LANDING = "/workspace/inventory";

const WORKSPACE = ONBOARDING_WORKSPACE_LANDING;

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

/**
 * Redirect target for `/onboarding/stock`, or null when it may render.
 * Stock is allowed only after the product milestone (`complete`).
 * If opening stock already exists or the user skipped, send them to Ready.
 */
export async function onboardingStockRedirect(
  state: OnboardingState,
): Promise<string | null> {
  switch (state.kind) {
    case "needsLocation":
    case "needsProduct":
      return onboardingEntryPath(state);
    case "notApplicable":
      return WORKSPACE;
    case "complete": {
      const ctx = await loadOnboardingStockContext(
        state.storeId,
        state.organizationId,
      );
      if (!ctx) return WORKSPACE;
      if (ctx.hasOpeningStock || ctx.stockSkipped) return "/onboarding/ready";
      return null;
    }
  }
}

/**
 * Redirect target for `/onboarding/ready`, or null when it may render.
 * Ready requires the product milestone; if stock is still unaddressed, nudge
 * to the stock interstitial first.
 */
export async function onboardingReadyRedirect(
  state: OnboardingState,
): Promise<string | null> {
  switch (state.kind) {
    case "notApplicable":
      return WORKSPACE;
    case "needsLocation":
    case "needsProduct":
      return onboardingEntryPath(state);
    case "complete": {
      const ctx = await loadOnboardingStockContext(
        state.storeId,
        state.organizationId,
      );
      if (!ctx) return null;
      if (!ctx.hasOpeningStock && !ctx.stockSkipped) return "/onboarding/stock";
      return null;
    }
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

/** Gate for `/onboarding/stock` — product done, stock not yet addressed. */
export async function requireOnboardingStock(): Promise<{
  state: CompleteState;
  stock: NonNullable<Awaited<ReturnType<typeof loadOnboardingStockContext>>>;
}> {
  const state = await loadOnboardingState();
  const target = await onboardingStockRedirect(state);
  if (target) redirect(target);
  if (state.kind !== "complete") redirect(WORKSPACE);
  const stock = await loadOnboardingStockContext(
    state.storeId,
    state.organizationId,
  );
  if (!stock) redirect(WORKSPACE);
  return { state, stock };
}

/** Gate for `/onboarding/ready` — product done and stock addressed or skipped. */
export async function requireOnboardingReady(): Promise<{
  state: CompleteState;
  stock: Awaited<ReturnType<typeof loadOnboardingStockContext>>;
}> {
  const state = await loadOnboardingState();
  const target = await onboardingReadyRedirect(state);
  if (target) redirect(target);
  if (state.kind !== "complete") redirect(WORKSPACE);
  const stock = await loadOnboardingStockContext(
    state.storeId,
    state.organizationId,
  );
  return { state, stock };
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
