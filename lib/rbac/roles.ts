/**
 * Active role identifiers for BKG Stock.
 *
 * Slice 5: The Prisma `User.role` / ActiveRole enum is legacy compatibility only.
 * Organization authority = OrganizationMember.role.
 * Platform authority = User.platformRole.
 * Role is never inside the JWT.
 *
 * Product scope now: staff login historically used admin | user.
 * client | supplier remain valid DB values for future portals — not assignable.
 */

export const ACTIVE_ROLES = ["admin", "user", "client", "supplier"] as const;

export type ActiveRole = (typeof ACTIVE_ROLES)[number];

/** Roles that may sign into the warehouse ops product today. */
export const STAFF_ROLES = ["admin", "user"] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

/** Public registration creates operator (`user`) until self-serve org onboarding (later slice). */
export const DEFAULT_PUBLIC_SIGNUP_ROLE: ActiveRole = "user";

/** Admin User Management may assign these (no client/supplier logins yet). */
export const ASSIGNABLE_ROLES = STAFF_ROLES;

export function isActiveRole(
  role: string | null | undefined,
): role is ActiveRole {
  return (
    role === "admin" ||
    role === "user" ||
    role === "client" ||
    role === "supplier"
  );
}

export function isStaffRole(
  role: string | null | undefined,
): role is StaffRole {
  return role === "admin" || role === "user";
}

/**
 * Normalize unknown/empty → `user` (safe default, never admin).
 */
export function normalizeRole(
  role: string | null | undefined,
): ActiveRole {
  if (!role || typeof role !== "string" || role.trim() === "") {
    return "user";
  }
  const r = role.trim();
  if (isActiveRole(r)) return r;
  return "user";
}

/** Alias used by policy checks. */
export function effectiveRole(
  role: string | null | undefined,
): ActiveRole {
  return normalizeRole(role);
}

export function isAdminRole(role: string | null | undefined): boolean {
  return effectiveRole(role) === "admin";
}

export function isStoreOperatorRole(
  role: string | null | undefined,
): boolean {
  const r = effectiveRole(role);
  return r === "admin" || r === "user";
}

export function isClientRole(role: string | null | undefined): boolean {
  return effectiveRole(role) === "client";
}

export function isSupplierRole(role: string | null | undefined): boolean {
  return effectiveRole(role) === "supplier";
}

export function isAssignableRole(
  role: string | null | undefined,
): role is StaffRole {
  return isStaffRole(role);
}
