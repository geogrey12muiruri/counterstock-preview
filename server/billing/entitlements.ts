/**
 * Organization-owned billing & entitlement resolution.
 * Source of truth: Organization → Subscription → Plan entitlements.
 * User.plan is never authoritative.
 */

import { prisma } from "@/server/db/client";
import {
  entitlementsForSubscription,
  PLAN_ENTITLEMENTS,
  type BillingPlanId,
} from "@/lib/billing/plans";
import { isStripeConfigured } from "@/lib/billing/stripe";

export type OrganizationBillingSnapshot = {
  organizationId: string;
  organizationName: string;
  plan: BillingPlanId;
  effectivePlan: BillingPlanId;
  subscriptionStatus: string;
  stripeConfigured: boolean;
  maxStores: number | null;
  maxSeats: number | null;
  storeCount: number;
  /** Active OrganizationMembers (OWNER included). */
  seatCount: number;
};

export type EntitlementAction = "create_store" | "add_organization_member";

/**
 * Ensure every Organization has an explicit Subscription row (Free by default).
 * Free is never represented as null.
 */
export async function ensureOrganizationSubscription(
  organizationId: string,
): Promise<{
  plan: BillingPlanId;
  status: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}> {
  const existing = await prisma.subscription.findUnique({
    where: { organizationId },
    select: {
      plan: true,
      status: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
    },
  });
  if (existing) {
    return {
      plan: existing.plan as BillingPlanId,
      status: existing.status,
      stripeCustomerId: existing.stripeCustomerId,
      stripeSubscriptionId: existing.stripeSubscriptionId,
    };
  }

  const created = await prisma.subscription.create({
    data: {
      organizationId,
      plan: "free",
      status: "active",
    },
    select: {
      plan: true,
      status: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
    },
  });
  return {
    plan: created.plan as BillingPlanId,
    status: created.status,
    stripeCustomerId: created.stripeCustomerId,
    stripeSubscriptionId: created.stripeSubscriptionId,
  };
}

export async function getOrganizationBilling(
  organizationId: string,
): Promise<OrganizationBillingSnapshot | null> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      name: true,
      subscription: {
        select: {
          plan: true,
          status: true,
        },
      },
      _count: {
        select: {
          stores: true,
          members: { where: { status: "active" } },
        },
      },
    },
  });
  if (!org) return null;

  const sub = org.subscription
    ? {
        plan: org.subscription.plan as BillingPlanId,
        status: org.subscription.status,
      }
    : await ensureOrganizationSubscription(organizationId);

  const caps = entitlementsForSubscription(sub.plan, sub.status);

  return {
    organizationId: org.id,
    organizationName: org.name,
    plan: caps.plan,
    effectivePlan: caps.effectivePlan,
    subscriptionStatus: sub.status,
    stripeConfigured: isStripeConfigured(),
    maxStores: caps.maxStores,
    maxSeats: caps.maxSeats,
    storeCount: org._count.stores,
    seatCount: org._count.members,
  };
}

/**
 * Central entitlement gate — authorize membership separately; this only
 * answers "does this Organization's subscription allow the action?".
 */
export async function checkEntitlement(
  organizationId: string,
  action: EntitlementAction,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const billing = await getOrganizationBilling(organizationId);
  if (!billing) {
    return { ok: false, error: "Organization not found." };
  }

  if (action === "create_store") {
    if (
      billing.maxStores != null &&
      billing.storeCount >= billing.maxStores
    ) {
      return {
        ok: false,
        error: `Your ${PLAN_ENTITLEMENTS[billing.effectivePlan].label} plan allows ${billing.maxStores} store${billing.maxStores === 1 ? "" : "s"}. Upgrade to add more.`,
      };
    }
    return { ok: true };
  }

  if (action === "add_organization_member") {
    if (billing.maxSeats != null && billing.seatCount >= billing.maxSeats) {
      return {
        ok: false,
        error: `Your ${PLAN_ENTITLEMENTS[billing.effectivePlan].label} plan allows ${billing.maxSeats} team seats. Upgrade to add more.`,
      };
    }
    return { ok: true };
  }

  return { ok: false, error: "Unknown entitlement action." };
}

/** @deprecated Use checkEntitlement(organizationId, "create_store"). */
export async function assertCanCreateStore(
  organizationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return checkEntitlement(organizationId, "create_store");
}

/** @deprecated Use checkEntitlement(organizationId, "add_organization_member"). */
export async function assertCanAddOrganizationMember(
  organizationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return checkEntitlement(organizationId, "add_organization_member");
}
