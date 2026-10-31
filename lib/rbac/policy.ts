/**
 * Role → permission matrix + ownership helpers.
 *
 * Slice 5: Tenant authorization must NOT use `can(user, …)` / User.role.
 * Use `canInStore` / OrganizationMember.role / platformRole instead.
 * The ActiveRole matrix below remains for legacy helpers and docs only.
 */

import type { Permission } from "./permissions";
import { PERMISSIONS } from "./permissions";
import {
  effectiveRole,
  isAdminRole,
  type ActiveRole,
} from "./roles";

/** Minimal actor for policy checks (session / mapped user). */
export type PolicyUser = {
  id: string;
  /**
   * @deprecated Legacy User.role — not organization authority (Slice 5).
   * Prefer OrganizationMember.role via canInStore / organization context.
   */
  role?: string | null;
};

/**
 * Canonical ActiveRole permission matrix (legacy login Role enum).
 * Organization authority maps through organization-permissions.ts instead.
 */
const ROLE_PERMISSIONS: Record<ActiveRole, readonly Permission[]> = {
  admin: PERMISSIONS,
  user: [
    "stores.switch",
    "catalog.read",
    "catalog.write",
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
  ],
  client: [
    "catalog.read",
    "orders.read",
    "orders.write",
    "invoices.read",
    "invoices.pay",
  ],
  supplier: [
    "catalog.read",
    "stock.read",
    "orders.read",
    "invoices.read",
  ],
};

export function permissionsForRole(
  role: string | null | undefined,
): readonly Permission[] {
  return ROLE_PERMISSIONS[effectiveRole(role)];
}

/**
 * @deprecated Slice 5 — uses legacy User.role / ActiveRole only.
 * Do not use for tenant authorization. Use `canInStore` or organizationRoleCan.
 */
export function can(
  user: PolicyUser | null | undefined,
  permission: Permission,
): boolean {
  if (!user?.id) return false;
  return permissionsForRole(user.role).includes(permission);
}

/** @deprecated Prefer store/org scoped checks. */
export function canAccessStoreOwnedRecord(
  user: PolicyUser | null | undefined,
  ownerUserId: string | null | undefined,
): boolean {
  if (!user?.id || !ownerUserId) return false;
  if (isAdminRole(user.role)) return true;
  if (effectiveRole(user.role) === "user") {
    return user.id === ownerUserId;
  }
  return false;
}

/** @deprecated Future portal helper — not tenant authority. */
export function canAccessAsBuyer(
  user: PolicyUser | null | undefined,
  clientId: string | null | undefined,
): boolean {
  if (!user?.id || !clientId) return false;
  if (effectiveRole(user.role) !== "client") return false;
  return user.id === clientId;
}

/**
 * @deprecated Prefer `canInStore`.
 */
export function canOnStoreResource(
  user: PolicyUser | null | undefined,
  permission: Permission,
  ownerUserId?: string | null,
): boolean {
  if (!can(user, permission)) return false;
  if (ownerUserId === undefined) return true;
  const role = effectiveRole(user?.role);
  if (role === "admin") return true;
  if (role === "user") return canAccessStoreOwnedRecord(user, ownerUserId);
  return true;
}
