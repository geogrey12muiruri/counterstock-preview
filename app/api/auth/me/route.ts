import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { PERMISSION_LABELS, requireSession } from "@/lib/rbac";
import { resolveEffectivePermissions } from "@/server/tenancy/effective-permissions";
import { listAccessibleStoreIds } from "@/server/tenancy/store-access";

/**
 * GET /api/auth/me
 * Current user + effective permissions from OrganizationMember (+ platformRole).
 * Legacy User.role is returned for compatibility but is not the permission source.
 */
export async function GET() {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const [permissions, storeIds] = await Promise.all([
    resolveEffectivePermissions(gate.user.id),
    listAccessibleStoreIds(gate.user),
  ]);

  return NextResponse.json({
    user: session,
    permissions: permissions.map((id) => ({
      id,
      label: PERMISSION_LABELS[id],
    })),
    accessibleStoreIds: storeIds,
  });
}
