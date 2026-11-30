import type { PolicyUser } from "@/lib/rbac";
import {
  orgRoleCanCreateStore,
  orgRoleCanManageTeam,
  type OrganizationMemberRoleId,
} from "@/lib/tenancy/organization-roles";
import {
  getCurrentOrganizationIdHint,
  resolveOrganizationContext,
  type OrganizationContext,
} from "@/server/tenancy/organization-context";

export type SetupAgentAccess =
  | {
      ok: true;
      user: PolicyUser;
      context: OrganizationContext;
      organizationId: string;
      organizationRole: OrganizationMemberRoleId;
    }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Setup Agent mutations require OWNER or ADMIN of the active organization.
 * Organization id hints are verified against membership — never trusted alone.
 */
export async function requireSetupAgentAccess(
  user: PolicyUser | null | undefined,
  preferredOrganizationId?: string | null,
): Promise<SetupAgentAccess> {
  if (!user?.id) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const hint =
    preferredOrganizationId ?? (await getCurrentOrganizationIdHint());
  const resolved = await resolveOrganizationContext(user.id, hint);
  if (!resolved.ok) {
    const map: Record<string, { status: 401 | 403; error: string }> = {
      UNAUTHENTICATED: { status: 401, error: "Unauthorized" },
      NO_MEMBERSHIP: {
        status: 403,
        error: "No active organization membership.",
      },
      FORBIDDEN_ORG: {
        status: 403,
        error: "Not a member of that organization.",
      },
      ORG_SUSPENDED: {
        status: 403,
        error: "Organization is suspended.",
      },
      ORG_PENDING: {
        status: 403,
        error: "Organization is pending activation.",
      },
    };
    const mapped = map[resolved.error.code] ?? {
      status: 403 as const,
      error: "Forbidden",
    };
    return { ok: false, ...mapped };
  }

  const role = resolved.context.organizationRole;
  if (!orgRoleCanCreateStore(role) || !orgRoleCanManageTeam(role)) {
    return {
      ok: false,
      status: 403,
      error: "Only organization owners or admins can use the Setup Agent.",
    };
  }

  return {
    ok: true,
    user,
    context: resolved.context,
    organizationId: resolved.context.organizationId,
    organizationRole: role,
  };
}
