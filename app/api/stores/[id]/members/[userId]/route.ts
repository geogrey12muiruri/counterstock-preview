import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  removeStoreMember,
  updateMemberBodySchema,
  updateStoreMember,
} from "@/server/tenancy/store-member-service";

type RouteContext = {
  params: Promise<{ id: string; userId: string }>;
};

/** PATCH — change member role (fix mistaken owner/operator assignment). */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id: storeId, userId } = await context.params;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateMemberBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "memberRole must be owner or operator." },
      { status: 400 },
    );
  }

  const result = await updateStoreMember(
    gate.user,
    storeId,
    userId,
    parsed.data,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ member: result.member });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id: storeId, userId } = await context.params;
  const result = await removeStoreMember(gate.user, storeId, userId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}
