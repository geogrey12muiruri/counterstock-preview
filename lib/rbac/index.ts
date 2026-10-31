/**
 * BKG Stock RBAC — centralized policy helpers.
 * JWT = { userId, sv } only. Tenant authority = OrganizationMember (Slice 5).
 * Legacy ActiveRole / User.role helpers remain for compatibility — not tenant authz.
 */

export {
  ACTIVE_ROLES,
  ASSIGNABLE_ROLES,
  DEFAULT_PUBLIC_SIGNUP_ROLE,
  STAFF_ROLES,
  effectiveRole,
  isActiveRole,
  isAdminRole,
  isAssignableRole,
  isClientRole,
  isStaffRole,
  isStoreOperatorRole,
  isSupplierRole,
  normalizeRole,
  type ActiveRole,
  type StaffRole,
} from "./roles";

export {
  PERMISSIONS,
  PERMISSION_LABELS,
  isPermission,
  type Permission,
} from "./permissions";

export {
  can,
  canAccessAsBuyer,
  canAccessStoreOwnedRecord,
  canOnStoreResource,
  permissionsForRole,
  type PolicyUser,
} from "./policy";

export {
  requirePermission,
  requirePlatformAdminGate,
  requireSession,
  type RequirePermissionResult,
  type RequireSessionResult,
} from "./guards";
