/**
 * Self-serve Free onboarding policy.
 *
 * Gate: set SELF_SERVE_ENABLED=true in the environment to open public signup.
 * Default (unset / any other value) keeps public organization signup closed.
 *
 * Signup must create Organization → OWNER → Free Subscription atomically.
 * User.plan is never entitlement authority.
 */

import { PLAN_ENTITLEMENTS, type BillingPlanId } from "@/lib/billing/plans";

export const SELF_SERVE_SIGNUP_PLAN: BillingPlanId = "free";

/**
 * Explicit public-signup gate.
 * Reads process.env.SELF_SERVE_ENABLED — must be the string "true" to enable.
 */
export function isSelfServeEnabled(): boolean {
  return process.env.SELF_SERVE_ENABLED?.trim().toLowerCase() === "true";
}

export function freePlanStoreLimit(): number {
  return PLAN_ENTITLEMENTS.free.maxStores ?? 1;
}

/** Max active OrganizationMembers including OWNER. */
export function freePlanSeatLimit(): number {
  return PLAN_ENTITLEMENTS.free.maxSeats ?? 2;
}
