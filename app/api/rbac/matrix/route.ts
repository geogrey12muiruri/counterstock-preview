import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import {
  ORGANIZATION_MEMBER_ROLES,
  PLATFORM_ADMIN,
} from "@/lib/tenancy/organization-roles";
import {
  PLATFORM_PERMISSIONS,
  permissionsForOrganizationRole,
} from "@/lib/tenancy/organization-permissions";
import {
  PERMISSIONS,
  PERMISSION_LABELS,
  requirePlatformAdminGate,
} from "@/lib/rbac";

/**
 * GET /api/rbac/matrix
 * Organization + platform permission matrix — PLATFORM_ADMIN only.
 */
export async function GET() {
  const session = await getSessionUser();
  const gate = await requirePlatformAdminGate(session);
  if (!gate.ok) return gate.response;

  const organization = ORGANIZATION_MEMBER_ROLES.map((role) => {
    const granted = new Set(permissionsForOrganizationRole(role));
    return {
      role,
      permissions: PERMISSIONS.map((permission) => ({
        permission,
        label: PERMISSION_LABELS[permission],
        granted: granted.has(permission),
      })),
    };
  });

  const platformGranted = new Set<string>(PLATFORM_PERMISSIONS);

  return NextResponse.json({
    platformRole: PLATFORM_ADMIN,
    platformPermissions: PERMISSIONS.map((permission) => ({
      permission,
      label: PERMISSION_LABELS[permission],
      granted: platformGranted.has(permission),
    })),
    organization,
  });
}
