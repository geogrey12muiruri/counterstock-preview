import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  setMemberStatusBodySchema,
  setOrganizationMemberStatus,
} from "@/server/tenancy/organization-member-service";

type Ctx = { params: Promise<{ userId: string }> };

/** PATCH /api/organization/members/[userId] — enable/disable org seat. */
export async function PATCH(request: NextRequest, context: Ctx) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { userId } = await context.params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = setMemberStatusBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "status must be active or disabled." },
      { status: 400 },
    );
  }

  const result = await setOrganizationMemberStatus(
    gate.user,
    userId,
    parsed.data.status,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ member: result.member });
}
