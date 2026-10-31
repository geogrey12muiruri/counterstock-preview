import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { listOrganizationMembersForActor } from "@/server/tenancy/organization-member-service";

/** GET /api/organization/members — active org's OrganizationMembers (seat roster). */
export async function GET(_request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const result = await listOrganizationMembersForActor(gate.user);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    organizationId: result.organizationId,
    members: result.members,
  });
}
