import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  loadSessionDetail,
  saveSetupRequirements,
} from "@/server/setup-agent/session-service";
import { serializeSessionDetail } from "@/server/setup-agent/serialize";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const body = json as { organizationId?: string; requirements?: unknown };
  const result = await saveSetupRequirements(
    gate.user,
    id,
    body.requirements ?? json,
    body.organizationId,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const detail = await loadSessionDetail(
    gate.user,
    result.session.id,
    result.session.organizationId,
  );
  if (!detail.ok) {
    return NextResponse.json({ error: detail.error }, { status: detail.status });
  }
  return NextResponse.json(serializeSessionDetail(detail.detail));
}
