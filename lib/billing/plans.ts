/**
 * Self-serve SaaS plans — platform-defined commercial definitions.
 * Entitlements are applied via Organization.Subscription, never User.plan.
 */

export const BILLING_PLANS = ["free", "standard", "business"] as const;
export type BillingPlanId = (typeof BILLING_PLANS)[number];

export type PlanEntitlements = {
  /** Max stores under the Organization. null = unlimited. */
  maxStores: number | null;
  /**
   * Max active OrganizationMembers (OWNER counts as a seat).
   * StoreMember rows do not consume seats.
   * null = unlimited.
   */
  maxSeats: number | null;
  label: string;
  monthlyUsd: number | null;
};

export const PLAN_ENTITLEMENTS: Record<BillingPlanId, PlanEntitlements> = {
  free: {
    label: "Free",
    monthlyUsd: null,
    maxStores: 1,
    maxSeats: 2,
  },
  standard: {
    label: "Standard",
    monthlyUsd: 19,
    maxStores: null,
    maxSeats: null,
  },
  business: {
    label: "Business",
    monthlyUsd: 49,
    maxStores: null,
    maxSeats: null,
  },
};

export function isBillingPlanId(value: unknown): value is BillingPlanId {
  return (
    typeof value === "string" &&
    (BILLING_PLANS as readonly string[]).includes(value)
  );
}

export function isPaidPlan(
  plan: BillingPlanId,
): plan is "standard" | "business" {
  return plan === "standard" || plan === "business";
}

/**
 * Effective plan for entitlement checks.
 * Past-due / canceled / expired paid subscriptions fall back to free limits.
 * Organization.status (suspended) is a separate operational gate.
 */
export function effectivePlan(
  plan: BillingPlanId,
  subscriptionStatus: string | null | undefined,
): BillingPlanId {
  if (plan === "free") return "free";
  const ok =
    !subscriptionStatus ||
    subscriptionStatus === "active" ||
    subscriptionStatus === "trialing";
  return ok ? plan : "free";
}

export function entitlementsForSubscription(
  plan: BillingPlanId,
  subscriptionStatus: string | null | undefined,
): PlanEntitlements & { plan: BillingPlanId; effectivePlan: BillingPlanId } {
  const eff = effectivePlan(plan, subscriptionStatus);
  return {
    ...PLAN_ENTITLEMENTS[eff],
    plan,
    effectivePlan: eff,
  };
}
