/**
 * Organization-role → permission matrix (Slice 5 authority source).
 *
 * Platform permissions are NOT granted by organization roles.
 * Platform authority uses User.platformRole separately.
 */

import type { Permission } from "@/lib/rbac/permissions";
import type { OrganizationMemberRoleId } from "@/lib/tenancy/organization-roles";

/** Permissions that require PLATFORM_ADMIN — never via OrganizationMember. */
export const PLATFORM_PERMISSIONS = [
  "users.manage",
  "system-config.manage",
  "audit.read",
  "admin.portal",
] as const satisfies readonly Permission[];

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export function isPlatformPermission(
  permission: Permission,
): permission is PlatformPermission {
  return (PLATFORM_PERMISSIONS as readonly string[]).includes(permission);
}

/** OWNER / ADMIN — full tenant ops including stores.manage, not platform. */
const OWNER_ADMIN_PERMISSIONS: readonly Permission[] = [
  "stores.manage",
  "stores.switch",
  "catalog.read",
  "catalog.write",
  "services.read",
  "services.write",
  "stock.read",
  "stock.write",
  "orders.read",
  "orders.write",
  "pos.checkout",
  "pricing.read",
  "pricing.write",
  "purchasing.read",
  "purchasing.write",
  "invoices.read",
  "invoices.write",
  "invoices.pay",
];

/** OPERATOR — store ops when StoreMember assigned; no stores.manage / catalogue or services write. */
const OPERATOR_PERMISSIONS: readonly Permission[] = [
  "stores.switch",
  "catalog.read",
  "services.read",
  "stock.read",
  "stock.write",
  "orders.read",
  "orders.write",
  "pos.checkout",
  "pricing.read",
  "pricing.write",
  "purchasing.read",
  "purchasing.write",
  "invoices.read",
  "invoices.write",
  "invoices.pay",
];

/**
 * Permissions granted by an organization membership role.
 * Does not consult User.role.
 */
export function permissionsForOrganizationRole(
  role: OrganizationMemberRoleId,
): readonly Permission[] {
  if (role === "OWNER" || role === "ADMIN") {
    return OWNER_ADMIN_PERMISSIONS;
  }
  return OPERATOR_PERMISSIONS;
}

export function organizationRoleCan(
  role: OrganizationMemberRoleId,
  permission: Permission,
): boolean {
  if (isPlatformPermission(permission)) return false;
  return permissionsForOrganizationRole(role).includes(permission);
}
