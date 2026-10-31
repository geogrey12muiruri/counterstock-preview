/**
 * Server-resolved Organization context.
 * Cookies / client ids are selectors only — membership is always re-verified.
 */

import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import {
  CURRENT_ORGANIZATION_COOKIE,
  CURRENT_ORGANIZATION_MAX_AGE_SECONDS,
} from "@/lib/stores/organization-cookie";
import {
  entitlementsForSubscription,
  type BillingPlanId,
} from "@/lib/billing/plans";
import type { OrganizationMemberRoleId } from "@/lib/tenancy/organization-roles";
import { isPlatformAdmin } from "@/lib/tenancy/organization-roles";

export type OrganizationEntitlements = {
  plan: BillingPlanId;
  maxStores: number | null;
  maxSeats: number | null;
  subscriptionStatus: string;
};

export type OrganizationContext = {
  userId: string;
  organizationId: string;
  membershipId: string;
  organizationRole: OrganizationMemberRoleId;
  organizationStatus: "active" | "pending" | "suspended";
  entitlements: OrganizationEntitlements;
};

export type OrganizationContextError =
  | { code: "UNAUTHENTICATED" }
  | { code: "NO_MEMBERSHIP" }
  | { code: "FORBIDDEN_ORG" }
  | { code: "ORG_SUSPENDED" }
  | { code: "ORG_PENDING" };

export async function getCurrentOrganizationIdHint(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CURRENT_ORGANIZATION_COOKIE)?.value ?? null;
}

export async function setCurrentOrganizationCookie(
  organizationId: string,
): Promise<void> {
  const jar = await cookies();
  jar.set(CURRENT_ORGANIZATION_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: CURRENT_ORGANIZATION_MAX_AGE_SECONDS,
  });
}

function entitlementsFromSubscription(sub: {
  plan: BillingPlanId;
  status: string;
} | null): OrganizationEntitlements {
  const raw = (sub?.plan ?? "free") as BillingPlanId;
  const status = sub?.status ?? "active";
  const caps = entitlementsForSubscription(raw, status);
  return {
    plan: caps.effectivePlan,
    maxStores: caps.maxStores,
    maxSeats: caps.maxSeats,
    subscriptionStatus: status,
  };
}

/**
 * Resolve active OrganizationContext for a user.
 * Hint org id is verified against active membership — never trusted alone.
 */
export async function resolveOrganizationContext(
  userId: string,
  hintOrganizationId?: string | null,
): Promise<
  | { ok: true; context: OrganizationContext }
  | { ok: false; error: OrganizationContextError }
> {
  if (!userId) return { ok: false, error: { code: "UNAUTHENTICATED" } };

  const memberships = await prisma.organizationMember.findMany({
    where: { userId, status: "active" },
    include: {
      organization: {
        select: {
          id: true,
          status: true,
          subscription: { select: { plan: true, status: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  if (memberships.length === 0) {
    return { ok: false, error: { code: "NO_MEMBERSHIP" } };
  }

  if (hintOrganizationId) {
    const hinted = memberships.find(
      (m) => m.organizationId === hintOrganizationId,
    );
    if (!hinted) {
      return { ok: false, error: { code: "FORBIDDEN_ORG" } };
    }
    if (hinted.organization.status === "suspended") {
      return { ok: false, error: { code: "ORG_SUSPENDED" } };
    }
    if (hinted.organization.status === "pending") {
      return { ok: false, error: { code: "ORG_PENDING" } };
    }
    if (hinted.organization.status !== "active") {
      return { ok: false, error: { code: "ORG_SUSPENDED" } };
    }
    return {
      ok: true,
      context: {
        userId,
        organizationId: hinted.organization.id,
        membershipId: hinted.id,
        organizationRole: hinted.role as OrganizationMemberRoleId,
        organizationStatus: "active",
        entitlements: entitlementsFromSubscription(
          hinted.organization.subscription
            ? {
                plan: hinted.organization.subscription.plan as BillingPlanId,
                status: hinted.organization.subscription.status,
              }
            : null,
        ),
      },
    };
  }

  const activeMemberships = memberships.filter(
    (m) => m.organization.status === "active",
  );
  if (activeMemberships.length === 0) {
    const anyPending = memberships.some(
      (m) => m.organization.status === "pending",
    );
    return {
      ok: false,
      error: { code: anyPending ? "ORG_PENDING" : "ORG_SUSPENDED" },
    };
  }

  const chosen = activeMemberships[0]!;
  const org = chosen.organization;

  return {
    ok: true,
    context: {
      userId,
      organizationId: org.id,
      membershipId: chosen.id,
      organizationRole: chosen.role as OrganizationMemberRoleId,
      organizationStatus: "active",
      entitlements: entitlementsFromSubscription(
        org.subscription
          ? {
              plan: org.subscription.plan as BillingPlanId,
              status: org.subscription.status,
            }
          : null,
      ),
    },
  };
}

export async function requireOrganizationContext(
  userId: string,
): Promise<
  | { ok: true; context: OrganizationContext }
  | { ok: false; error: OrganizationContextError }
> {
  const hint = await getCurrentOrganizationIdHint();
  return resolveOrganizationContext(userId, hint);
}

/** Explicit platform gate — never use for ordinary customer store APIs. */
export async function requirePlatformAdmin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { platformRole: true },
  });
  return isPlatformAdmin(user?.platformRole);
}
