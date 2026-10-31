/**
 * Store access via Organization membership — not User.role.
 *
 * OWNER/ADMIN → all stores in their organization(s)
 * OPERATOR → StoreMember assignment + active org membership for that store's org
 * StoreMember alone is never sufficient.
 * platformRole is never an implicit cross-tenant bypass here.
 */

import { prisma } from "@/server/db/client";
import type { Permission, PolicyUser } from "@/lib/rbac";
import {
  organizationRoleCan,
} from "@/lib/tenancy/organization-permissions";
import {
  orgRoleCanManageTeam,
  orgRoleCanWriteCatalogue,
  orgRoleHasAllStoresAccess,
  type OrganizationMemberRoleId,
} from "@/lib/tenancy/organization-roles";
import type { OrganizationContext } from "@/server/tenancy/organization-context";

export type StoreAccessKind = "org_wide" | "assigned";

export type StoreAccess = {
  storeId: string;
  organizationId: string;
  organizationRole: OrganizationMemberRoleId;
  storeAccess: StoreAccessKind;
  organizationStatus: "active" | "pending" | "suspended";
};

/**
 * Resolve whether the user may act in this store (tenant-local).
 * Returns null when forbidden, suspended, or unauthenticated.
 */
export async function resolveStoreAccess(
  user: PolicyUser | null | undefined,
  storeId: string | null | undefined,
): Promise<StoreAccess | null> {
  if (!user?.id || !storeId) return null;

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true, organizationId: true },
  });
  if (!store) return null;

  const membership = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: store.organizationId,
        userId: user.id,
      },
    },
    include: {
      organization: { select: { status: true } },
    },
  });

  if (!membership || membership.status !== "active") return null;
  if (membership.organization.status !== "active") return null;

  const role = membership.role as OrganizationMemberRoleId;

  if (orgRoleHasAllStoresAccess(role)) {
    return {
      storeId: store.id,
      organizationId: store.organizationId,
      organizationRole: role,
      storeAccess: "org_wide",
      organizationStatus: "active",
    };
  }

  // OPERATOR — requires StoreMember assignment
  const assignment = await prisma.storeMember.findUnique({
    where: {
      storeId_userId: { storeId: store.id, userId: user.id },
    },
    select: { id: true },
  });
  if (!assignment) return null;

  return {
    storeId: store.id,
    organizationId: store.organizationId,
    organizationRole: role,
    storeAccess: "assigned",
    organizationStatus: "active",
  };
}

export async function listAccessibleStoreIds(
  user: PolicyUser | null | undefined,
): Promise<string[]> {
  if (!user?.id) return [];

  const memberships = await prisma.organizationMember.findMany({
    where: {
      userId: user.id,
      status: "active",
      organization: { status: "active" },
    },
    select: {
      organizationId: true,
      role: true,
    },
  });

  if (memberships.length === 0) return [];

  const orgWideIds = memberships
    .filter((m) =>
      orgRoleHasAllStoresAccess(m.role as OrganizationMemberRoleId),
    )
    .map((m) => m.organizationId);

  const operatorOrgIds = memberships
    .filter(
      (m) => !orgRoleHasAllStoresAccess(m.role as OrganizationMemberRoleId),
    )
    .map((m) => m.organizationId);

  const ids = new Set<string>();

  if (orgWideIds.length > 0) {
    const stores = await prisma.store.findMany({
      where: { organizationId: { in: orgWideIds } },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    for (const s of stores) ids.add(s.id);
  }

  if (operatorOrgIds.length > 0) {
    const assigned = await prisma.storeMember.findMany({
      where: {
        userId: user.id,
        store: { organizationId: { in: operatorOrgIds } },
      },
      select: { storeId: true },
    });
    for (const a of assigned) ids.add(a.storeId);
  }

  return [...ids];
}

/**
 * Permission + store access via Organization membership.
 * User.role is never consulted.
 */
export async function canInStore(
  user: PolicyUser | null | undefined,
  permission: Permission,
  storeId: string | null | undefined,
): Promise<boolean> {
  if (!user?.id || !storeId) return false;

  const access = await resolveStoreAccess(user, storeId);
  if (!access) return false;

  if (permission === "stores.manage") {
    return orgRoleCanManageTeam(access.organizationRole);
  }

  if (permission === "catalog.write") {
    return orgRoleCanWriteCatalogue(access.organizationRole);
  }

  return organizationRoleCan(access.organizationRole, permission);
}

export function assertStoreInOrganization(
  storeOrganizationId: string,
  organizationId: string,
): boolean {
  return storeOrganizationId === organizationId;
}

export type StoreContext = {
  organization: OrganizationContext;
  storeId: string;
  storeName: string;
  storeAccess: StoreAccessKind;
};

/**
 * Build StoreContext from org context + store id (verified).
 * Never construct from a store ID alone.
 */
export async function resolveStoreContext(
  organization: OrganizationContext,
  storeId: string,
): Promise<StoreContext | null> {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true, name: true, organizationId: true },
  });
  if (!store) return null;
  if (!assertStoreInOrganization(store.organizationId, organization.organizationId)) {
    return null;
  }

  const access = await resolveStoreAccess(
    { id: organization.userId },
    store.id,
  );
  if (!access) return null;
  if (access.organizationId !== organization.organizationId) return null;

  return {
    organization,
    storeId: store.id,
    storeName: store.name,
    storeAccess: access.storeAccess,
  };
}

export type StoreContextError =
  | { code: "NO_STORE" }
  | { code: "FORBIDDEN_STORE" };

/**
 * Require StoreContext under an already-resolved OrganizationContext.
 */
export async function requireStoreContext(
  organization: OrganizationContext,
  storeId: string | null | undefined,
): Promise<
  | { ok: true; context: StoreContext }
  | { ok: false; error: StoreContextError }
> {
  if (!storeId) return { ok: false, error: { code: "NO_STORE" } };
  const context = await resolveStoreContext(organization, storeId);
  if (!context) return { ok: false, error: { code: "FORBIDDEN_STORE" } };
  return { ok: true, context };
}

/** @deprecated Pure test helper — store membership list only; ignores User.role. */
export type StoreMembership = {
  storeId: string;
  memberRole?: "owner" | "operator";
};

export function hasStoreMembership(
  user: PolicyUser | null | undefined,
  storeId: string,
  memberships: readonly StoreMembership[],
): boolean {
  if (!user?.id || !storeId) return false;
  return memberships.some((m) => m.storeId === storeId);
}

/**
 * @deprecated Test/legacy helper. Does not use User.role.
 * Production authorization must use `canInStore` (OrganizationMember).
 */
export function canInStoreWithMemberships(
  user: PolicyUser | null | undefined,
  permission: Permission,
  storeId: string,
  memberships: readonly StoreMembership[],
): boolean {
  void permission;
  return hasStoreMembership(user, storeId, memberships);
}
