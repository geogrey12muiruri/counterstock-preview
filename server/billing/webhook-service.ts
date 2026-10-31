/**
 * Stripe webhooks — update Organization.Subscription (never User.plan).
 */

import type Stripe from "stripe";
import { prisma } from "@/server/db/client";
import {
  isBillingPlanId,
  type BillingPlanId,
} from "@/lib/billing/plans";
import { getStripe } from "@/lib/billing/stripe";
import type { SubscriptionStatus } from "@prisma/client";

function planFromMetadata(
  metadata: Stripe.Metadata | null | undefined,
): BillingPlanId | null {
  const raw = metadata?.plan;
  if (isBillingPlanId(raw) && raw !== "free") return raw;
  return null;
}

function mapStripeStatus(status: string): SubscriptionStatus {
  switch (status) {
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "canceled":
    case "unpaid":
      return "canceled";
    case "incomplete_expired":
      return "expired";
    case "active":
    default:
      return "active";
  }
}

async function applySubscriptionToOrganization(
  organizationId: string,
  subscription: Stripe.Subscription,
  planHint?: BillingPlanId | null,
) {
  const plan =
    planHint ??
    planFromMetadata(subscription.metadata) ??
    ("standard" as BillingPlanId);

  const status = mapStripeStatus(subscription.status);
  const paidActive = status === "active" || status === "trialing";
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;

  await prisma.subscription.upsert({
    where: { organizationId },
    create: {
      organizationId,
      plan: paidActive ? plan : "free",
      status,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscription.id,
    },
    update: {
      plan: paidActive ? plan : "free",
      status,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscription.id,
    },
  });
}

async function resolveOrganizationId(params: {
  organizationId?: string | null;
  userId?: string | null;
  customerId?: string | null;
  subscriptionId?: string | null;
}): Promise<string | null> {
  if (params.organizationId) {
    const org = await prisma.organization.findUnique({
      where: { id: params.organizationId },
      select: { id: true },
    });
    if (org) return org.id;
  }

  if (params.customerId) {
    const byCustomer = await prisma.subscription.findUnique({
      where: { stripeCustomerId: params.customerId },
      select: { organizationId: true },
    });
    if (byCustomer) return byCustomer.organizationId;
  }

  if (params.subscriptionId) {
    const bySub = await prisma.subscription.findUnique({
      where: { stripeSubscriptionId: params.subscriptionId },
      select: { organizationId: true },
    });
    if (bySub) return bySub.organizationId;
  }

  // Legacy fallback: OWNER of exactly one organization.
  if (params.userId) {
    const ownerships = await prisma.organizationMember.findMany({
      where: {
        userId: params.userId,
        role: "OWNER",
        status: "active",
      },
      select: { organizationId: true },
      take: 2,
    });
    if (ownerships.length === 1) return ownerships[0]!.organizationId;
  }

  return null;
}

export async function handleStripeWebhookEvent(
  event: Stripe.Event,
): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== "subscription") return;

      const organizationId =
        session.metadata?.organizationId ??
        session.client_reference_id ??
        null;
      const userId = session.metadata?.userId ?? null;
      const plan = planFromMetadata(session.metadata);
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id;

      if (!subscriptionId) return;

      const resolved = await resolveOrganizationId({
        organizationId,
        userId,
      });
      if (!resolved) return;

      const stripe = getStripe();
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      await applySubscriptionToOrganization(resolved, subscription, plan);
      return;
    }

    case "customer.subscription.updated":
    case "customer.subscription.created": {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;
      const organizationId = await resolveOrganizationId({
        organizationId: subscription.metadata?.organizationId ?? null,
        userId: subscription.metadata?.userId ?? null,
        customerId,
        subscriptionId: subscription.id,
      });
      if (!organizationId) return;
      await applySubscriptionToOrganization(organizationId, subscription);
      return;
    }

    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;
      const organizationId = await resolveOrganizationId({
        organizationId: subscription.metadata?.organizationId ?? null,
        userId: subscription.metadata?.userId ?? null,
        customerId,
        subscriptionId: subscription.id,
      });
      if (!organizationId) return;
      await prisma.subscription.update({
        where: { organizationId },
        data: {
          plan: "free",
          status: "canceled",
          stripeSubscriptionId: null,
        },
      });
      return;
    }

    default:
      return;
  }
}
