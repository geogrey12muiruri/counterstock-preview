-- Slice 6: Ensure every Organization has an explicit Subscription (Free default).
-- Best-effort: copy unambiguous User Stripe billing ids onto OWNER's sole-org Subscription.
-- User.plan remains for compatibility but is not authoritative.

INSERT INTO "Subscription" (
  "id",
  "organizationId",
  "plan",
  "status",
  "createdAt",
  "updatedAt"
)
SELECT
  'sub_bf_' || o."id",
  o."id",
  'free'::"BillingPlan",
  'active'::"SubscriptionStatus",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Organization" o
LEFT JOIN "Subscription" s ON s."organizationId" = o."id"
WHERE s."id" IS NULL;

-- Copy Stripe customer/subscription from User → Subscription only when:
-- 1) User has a stripeCustomerId
-- 2) User is active OWNER of exactly one Organization
-- 3) That Subscription has no stripeCustomerId yet
UPDATE "Subscription" AS sub
SET
  "stripeCustomerId" = u."stripeCustomerId",
  "stripeSubscriptionId" = COALESCE(u."stripeSubscriptionId", sub."stripeSubscriptionId"),
  "plan" = CASE
    WHEN u."plan" IN ('standard', 'business')
      AND (
        u."subscriptionStatus" IS NULL
        OR u."subscriptionStatus" IN ('active', 'trialing')
      )
      THEN u."plan"
    ELSE sub."plan"
  END,
  "status" = CASE
    WHEN u."subscriptionStatus" = 'trialing' THEN 'trialing'::"SubscriptionStatus"
    WHEN u."subscriptionStatus" = 'past_due' THEN 'past_due'::"SubscriptionStatus"
    WHEN u."subscriptionStatus" = 'canceled' THEN 'canceled'::"SubscriptionStatus"
    WHEN u."subscriptionStatus" = 'expired' THEN 'expired'::"SubscriptionStatus"
    ELSE 'active'::"SubscriptionStatus"
  END,
  "updatedAt" = CURRENT_TIMESTAMP
FROM "User" u
INNER JOIN "OrganizationMember" om
  ON om."userId" = u."id"
  AND om."role" = 'OWNER'
  AND om."status" = 'active'
WHERE sub."organizationId" = om."organizationId"
  AND u."stripeCustomerId" IS NOT NULL
  AND sub."stripeCustomerId" IS NULL
  AND (
    SELECT COUNT(*)::int
    FROM "OrganizationMember" om2
    WHERE om2."userId" = u."id"
      AND om2."role" = 'OWNER'
      AND om2."status" = 'active'
  ) = 1;
