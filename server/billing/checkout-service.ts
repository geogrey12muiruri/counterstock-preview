/**
 * Stripe Checkout / Portal — Organization Subscription is the billing customer.
 */

import { prisma } from "@/server/db/client";
import {
  isBillingPlanId,
  isPaidPlan,
  type BillingPlanId,
} from "@/lib/billing/plans";
import {
  appBaseUrl,
  getStripe,
  isStripeConfigured,
  stripePriceIdForPlan,
} from "@/lib/billing/stripe";
import { orgRoleCanManageBilling } from "@/lib/tenancy/organization-roles";
import { requireOrganizationContext } from "@/server/tenancy/organization-context";
import { ensureOrganizationSubscription } from "@/server/billing/entitlements";

export async function createCheckoutSession(
  userId: string,
  plan: BillingPlanId,
): Promise<
  | { ok: true; url: string }
  | { ok: false; status: 400 | 403 | 503; error: string }
> {
  if (!isPaidPlan(plan)) {
    return { ok: false, status: 400, error: "Free plan does not require checkout." };
  }
  if (!isStripeConfigured()) {
    return {
      ok: false,
      status: 503,
      error:
        "Stripe is not configured yet. Add STRIPE_SECRET_KEY and price IDs (see docs/BILLING_PHASE1.md).",
    };
  }

  const orgCtx = await requireOrganizationContext(userId);
  if (!orgCtx.ok) {
    return {
      ok: false,
      status: 403,
      error: "No active organization membership.",
    };
  }
  if (!orgRoleCanManageBilling(orgCtx.context.organizationRole)) {
    return {
      ok: false,
      status: 403,
      error: "Only organization owners can manage billing.",
    };
  }

  const organizationId = orgCtx.context.organizationId;
  const priceId = stripePriceIdForPlan(plan);
  if (!priceId) {
    return {
      ok: false,
      status: 503,
      error: `Missing Stripe price env for ${plan}. Set STRIPE_PRICE_${plan.toUpperCase()}_MONTHLY.`,
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true },
  });
  if (!user) {
    return { ok: false, status: 400, error: "Account not found." };
  }

  const sub = await ensureOrganizationSubscription(organizationId);
  const stripe = getStripe();
  let customerId = sub.stripeCustomerId;

  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: user.name,
      metadata: {
        organizationId,
        userId: user.id,
      },
    });
    customerId = customer.id;
    await prisma.subscription.update({
      where: { organizationId },
      data: { stripeCustomerId: customerId },
    });
  }

  const base = appBaseUrl();
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: organizationId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${base}/workspace/billing?checkout=success`,
    cancel_url: `${base}/#pricing`,
    metadata: { organizationId, userId: user.id, plan },
    subscription_data: {
      metadata: { organizationId, userId: user.id, plan },
    },
  });

  if (!session.url) {
    return { ok: false, status: 503, error: "Stripe did not return a checkout URL." };
  }

  return { ok: true, url: session.url };
}

export async function createBillingPortalSession(
  userId: string,
): Promise<
  | { ok: true; url: string }
  | { ok: false; status: 400 | 403 | 503; error: string }
> {
  if (!isStripeConfigured()) {
    return {
      ok: false,
      status: 503,
      error: "Stripe is not configured yet.",
    };
  }

  const orgCtx = await requireOrganizationContext(userId);
  if (!orgCtx.ok) {
    return {
      ok: false,
      status: 403,
      error: "No active organization membership.",
    };
  }
  if (!orgRoleCanManageBilling(orgCtx.context.organizationRole)) {
    return {
      ok: false,
      status: 403,
      error: "Only organization owners can manage billing.",
    };
  }

  const sub = await ensureOrganizationSubscription(
    orgCtx.context.organizationId,
  );
  if (!sub.stripeCustomerId) {
    return {
      ok: false,
      status: 400,
      error: "No billing customer yet. Start a paid plan first.",
    };
  }

  const stripe = getStripe();
  const base = appBaseUrl();
  const session = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: `${base}/workspace/billing`,
  });

  return { ok: true, url: session.url };
}

export function parseCheckoutPlan(raw: unknown): BillingPlanId | null {
  if (!isBillingPlanId(raw) || !isPaidPlan(raw)) return null;
  return raw;
}
