import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { CURRENT_STORE_COOKIE } from "@/lib/stores/store-cookie";
import {
  orgRoleCanCreateStore,
  type OrganizationMemberRoleId,
} from "@/lib/tenancy/organization-roles";
import { getCurrentOrganizationIdHint } from "@/server/tenancy/organization-context";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

/**
 * Onboarding state — derived live from Organization → Store → Product data.
 *
 * Read-only routing signal. NOT an authorization boundary: every domain
 * operation enforces its own tenancy / RBAC / entitlement checks.
 * Subscription / plan state is deliberately not consulted.
 */
export type OnboardingState =
  | { kind: "notApplicable" }
  | {
      kind: "needsLocation";
      organizationId: string;
      isFreshOrganization: boolean;
    }
  | {
      kind: "needsProduct";
      organizationId: string;
      /** Routing selector only — never proof of access. */
      storeId: string;
      isFreshOrganization: boolean;
    }
  | {
      kind: "complete";
      organizationId: string;
      /** Routing selector for Ready / Stock interstitial — never proof of access. */
      storeId: string;
      isFreshOrganization: false;
    };

type EligibleMembership = { organizationId: string };

/**
 * Pick the organization that owns onboarding for this user.
 *
 * Eligible: active membership, OWNER/ADMIN role, active organization.
 * The organization cookie is honoured only when it names an eligible
 * membership; otherwise the oldest eligible membership wins (same
 * `OrganizationMember.createdAt asc` convention as resolveOrganizationContext).
 */
async function resolveOnboardingOrganization(
  userId: string,
): Promise<EligibleMembership | null> {
  const memberships = await prisma.organizationMember.findMany({
    where: { userId },
    select: {
      organizationId: true,
      role: true,
      status: true,
      organization: { select: { status: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const eligible = memberships.filter(
    (m) =>
      m.status === "active" &&
      m.organization.status === "active" &&
      orgRoleCanCreateStore(m.role as OrganizationMemberRoleId),
  );
  if (eligible.length === 0) return null;

  const hint = await getCurrentOrganizationIdHint();
  const hinted = hint
    ? eligible.find((m) => m.organizationId === hint)
    : undefined;

  return { organizationId: (hinted ?? eligible[0]!).organizationId };
}

async function getCurrentStoreHint(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CURRENT_STORE_COOKIE)?.value ?? null;
}

/**
 * Current-store hint when the user can access it inside this organization;
 * otherwise the oldest active store, falling back to the oldest store.
 */
async function selectOnboardingStore(
  user: PolicyUser,
  organizationId: string,
  stores: { id: string; status: string }[],
): Promise<string> {
  const hint = await getCurrentStoreHint();
  if (hint && stores.some((s) => s.id === hint)) {
    const access = await resolveStoreAccess(user, hint);
    if (access?.organizationId === organizationId) return hint;
  }
  return (stores.find((s) => s.status === "active") ?? stores[0]!).id;
}

async function isFreshOrganization(organizationId: string): Promise<boolean> {
  const productCount = await prisma.product.count({
    where: { organizationId },
  });
  return productCount === 0;
}

/**
 * - notApplicable: no active OWNER/ADMIN membership in an active organization
 * - needsLocation: the organization has zero stores
 * - needsProduct: stores exist, but no product is active AND enabled in any
 *   store of the organization
 * - complete: at least one active product is enabled in any organization store
 *
 * isFreshOrganization: the organization has zero products of any status.
 */
export async function resolveOnboardingState(
  user: PolicyUser,
): Promise<OnboardingState> {
  if (!user?.id) return { kind: "notApplicable" };

  const org = await resolveOnboardingOrganization(user.id);
  if (!org) return { kind: "notApplicable" };
  const { organizationId } = org;

  const stores = await prisma.store.findMany({
    where: { organizationId },
    select: { id: true, status: true },
    orderBy: { createdAt: "asc" },
  });

  if (stores.length === 0) {
    return {
      kind: "needsLocation",
      organizationId,
      isFreshOrganization: await isFreshOrganization(organizationId),
    };
  }

  const activeEnabled = await prisma.productStoreConfiguration.findFirst({
    where: {
      enabled: true,
      store: { organizationId },
      product: { organizationId, status: "active" },
    },
    select: { id: true },
  });

  if (activeEnabled) {
    const storeId = await selectOnboardingStore(user, organizationId, stores);
    return {
      kind: "complete",
      organizationId,
      storeId,
      isFreshOrganization: false,
    };
  }

  const [storeId, fresh] = await Promise.all([
    selectOnboardingStore(user, organizationId, stores),
    isFreshOrganization(organizationId),
  ]);

  return {
    kind: "needsProduct",
    organizationId,
    storeId,
    isFreshOrganization: fresh,
  };
}

/**
 * @deprecated Transitional adapter for callers owned by later slices
 * (post-login routing and the onboarding pages). Use resolveOnboardingState.
 */
export type OnboardingEligibility =
  | { kind: "notEligible"; reason: string }
  | { kind: "noStore"; organizationId: string }
  | { kind: "inProgress"; organizationId: string; storeId: string }
  | { kind: "completed"; organizationId: string };

/** @deprecated Use resolveOnboardingState. */
export async function deriveOnboardingEligibility(
  user: PolicyUser,
): Promise<OnboardingEligibility> {
  const state = await resolveOnboardingState(user);
  switch (state.kind) {
    case "notApplicable":
      return {
        kind: "notEligible",
        reason:
          "Onboarding is available to organization owners and admins with an active account.",
      };
    case "needsLocation":
      return { kind: "noStore", organizationId: state.organizationId };
    case "needsProduct":
      return {
        kind: "inProgress",
        organizationId: state.organizationId,
        storeId: state.storeId,
      };
    case "complete":
      return { kind: "completed", organizationId: state.organizationId };
  }
}

/** @deprecated Use resolveOnboardingState. */
export function isOnboardingComplete(
  state: OnboardingEligibility,
): state is Extract<OnboardingEligibility, { kind: "completed" }> {
  return state.kind === "completed";
}

/** @deprecated Use resolveOnboardingState. */
export function isOnboardingInProgress(
  state: OnboardingEligibility,
): state is Extract<OnboardingEligibility, { kind: "inProgress" }> {
  return state.kind === "inProgress";
}
