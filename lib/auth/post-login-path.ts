import { cookies } from "next/headers";
import {
  CURRENT_STORE_COOKIE,
  CURRENT_STORE_MAX_AGE_SECONDS,
} from "@/lib/stores/store-cookie";
import type { PolicyUser } from "@/lib/rbac";
import {
  listAccessibleStoreIds,
  resolveStoreAccess,
} from "@/server/tenancy/store-access";
import { prisma } from "@/server/db/client";
import { orgRoleCanCreateStore } from "@/lib/tenancy/organization-roles";
import type { OrganizationMemberRoleId } from "@/lib/tenancy/organization-roles";
import { setCurrentOrganizationCookie } from "@/server/tenancy/organization-context";
import {
  deriveOnboardingEligibility,
  isOnboardingInProgress,
} from "@/server/onboarding/onboarding-eligibility";

export type AccessibleStore = {
  id: string;
  name: string;
  code: string | null;
  organizationId: string;
};

export async function listAccessibleStores(
  user: PolicyUser,
): Promise<AccessibleStore[]> {
  const ids = await listAccessibleStoreIds(user);
  if (ids.length === 0) return [];

  return prisma.store.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, code: true, organizationId: true },
    orderBy: { name: "asc" },
  });
}

export async function getCurrentStoreIdHint(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CURRENT_STORE_COOKIE)?.value ?? null;
}

export async function setCurrentStoreCookie(storeId: string): Promise<void> {
  const jar = await cookies();
  jar.set(CURRENT_STORE_COOKIE, storeId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: CURRENT_STORE_MAX_AGE_SECONDS,
  });
}

async function userCanCreateStore(userId: string): Promise<boolean> {
  const memberships = await prisma.organizationMember.findMany({
    where: {
      userId,
      status: "active",
      organization: { status: "active" },
    },
    select: { role: true },
  });
  return memberships.some((m) =>
    orgRoleCanCreateStore(m.role as OrganizationMemberRoleId),
  );
}

/**
 * Resolve where a signed-in staff user should go next.
 *
 * Single choke point for login, OAuth, verify-email, `/`, `/stores/select`,
 * `/waiting`, and `requireWorkspaceContext`.
 *
 * Onboarding routing (Model C — Controlled Hybrid):
 *   - eligible (active OWNER/ADMIN org) + no store yet  → /onboarding/welcome
 *   - eligible + first store, no active enabled product → /onboarding/product
 *   - eligible + completed (first meaningful value reached)  → /workspace
 *   - multi-store or non-eligible users fall through to existing logic
 *
 * Existing users are never forced through onboarding: a completed state routes
 * to the workspace exactly as before. Additional stores never restart it.
 */
export async function resolvePostLoginPath(
  user: PolicyUser,
): Promise<string> {
  const state = await deriveOnboardingEligibility(user);

  // Eligible for first-run onboarding — drive the guided flow.
  if (state.kind === "noStore") {
    return "/onboarding/welcome";
  }
  if (isOnboardingInProgress(state)) {
    await setCurrentStoreCookie(state.storeId);
    await setCurrentOrganizationCookie(state.organizationId);
    return `/onboarding/product?storeId=${encodeURIComponent(state.storeId)}`;
  }
  // completed → existing workspace routing below.
  // notEligible → fall through (operators / pending / suspended).

  const stores = await listAccessibleStores(user);

  if (stores.length === 0) {
    if (await userCanCreateStore(user.id)) return "/stores/new";
    return "/waiting";
  }

  const hint = await getCurrentStoreIdHint();
  if (hint) {
    const access = await resolveStoreAccess(user, hint);
    if (access) return "/workspace";
  }

  if (stores.length === 1) {
    await setCurrentStoreCookie(stores[0]!.id);
    await setCurrentOrganizationCookie(stores[0]!.organizationId);
    return "/workspace";
  }

  return "/stores/select";
}
