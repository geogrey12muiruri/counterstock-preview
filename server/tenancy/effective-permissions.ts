/**
 * Resolve effective permissions for an authenticated user (Slice 5).
 * Authority: OrganizationMember.role (+ optional platformRole).
 * Never User.role.
 */

import { prisma } from "@/server/db/client";
import type { Permission } from "@/lib/rbac/permissions";
import { PLATFORM_PERMISSIONS } from "@/lib/tenancy/organization-permissions";
import { permissionsForOrganizationRole } from "@/lib/tenancy/organization-permissions";
import type { OrganizationMemberRoleId } from "@/lib/tenancy/organization-roles";
import { isPlatformAdmin } from "@/lib/tenancy/organization-roles";

export async function resolveEffectivePermissions(
  userId: string,
): Promise<Permission[]> {
  const [memberships, user] = await Promise.all([
    prisma.organizationMember.findMany({
      where: {
        userId,
        status: "active",
        organization: { status: "active" },
      },
      select: { role: true },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { platformRole: true },
    }),
  ]);

  const granted = new Set<Permission>();

  for (const m of memberships) {
    for (const p of permissionsForOrganizationRole(
      m.role as OrganizationMemberRoleId,
    )) {
      granted.add(p);
    }
  }

  if (isPlatformAdmin(user?.platformRole)) {
    for (const p of PLATFORM_PERMISSIONS) {
      granted.add(p);
    }
  }

  return [...granted];
}
