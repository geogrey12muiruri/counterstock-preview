import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { loadSessionDetail } from "@/server/setup-agent/session-service";
import { serializeAction } from "@/server/setup-agent/serialize";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const orgHint = request.nextUrl.searchParams.get("organizationId");
  const detail = await loadSessionDetail(gate.user, id, orgHint);
  if (!detail.ok) {
    return NextResponse.json({ error: detail.error }, { status: detail.status });
  }
  return NextResponse.json({
    actions: detail.detail.actions.map(serializeAction),
    sessionStatus: detail.detail.session.status,
  });
}
