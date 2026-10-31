import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { deleteMappingProfile } from "@/server/catalogue/mapping-profile-service";
import { catalogueErrorResponse } from "@/server/catalogue/catalogue-http";

type RouteContext = { params: Promise<{ id: string }> };

/** DELETE /api/catalogue/import-profiles/[id] */
export async function DELETE(_request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const result = await deleteMappingProfile(gate.user, id);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ ok: true });
}
