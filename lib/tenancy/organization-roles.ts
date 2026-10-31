/**
 * Organization tenancy — Phase 1 foundation helpers (pure / testable).
 * Store and catalogue FK wiring land in later slices.
 */

export const ORGANIZATION_MEMBER_ROLES = [
  "OWNER",
  "ADMIN",
  "OPERATOR",
] as const;

export type OrganizationMemberRoleId =
  (typeof ORGANIZATION_MEMBER_ROLES)[number];

export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "expired",
] as const;

/** Public signup must never assign this. */
export const PLATFORM_ADMIN = "PLATFORM_ADMIN" as const;

export function isPlatformAdmin(
  platformRole: string | null | undefined,
): boolean {
  return platformRole === PLATFORM_ADMIN;
}

/** Tenant-local store access without StoreMember row. */
export function orgRoleHasAllStoresAccess(
  role: OrganizationMemberRoleId,
): boolean {
  return role === "OWNER" || role === "ADMIN";
}

export function orgRoleCanWriteCatalogue(
  role: OrganizationMemberRoleId,
): boolean {
  return role === "OWNER" || role === "ADMIN";
}

export function orgRoleCanManageBilling(
  role: OrganizationMemberRoleId,
): boolean {
  return role === "OWNER";
}

export function orgRoleCanManageTeam(
  role: OrganizationMemberRoleId,
): boolean {
  return role === "OWNER" || role === "ADMIN";
}

export function orgRoleCanCreateStore(
  role: OrganizationMemberRoleId,
): boolean {
  return role === "OWNER" || role === "ADMIN";
}
