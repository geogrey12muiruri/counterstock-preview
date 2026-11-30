import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  getActiveSetupSession,
  loadSessionDetail,
  startOrGetSetupSession,
} from "@/server/setup-agent/session-service";
import { serializeSession, serializeSessionDetail } from "@/server/setup-agent/serialize";
import { requireSetupAgentAccess } from "@/server/setup-agent/access";

/** GET — active session for the caller's organization (if any). */
export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const orgHint = request.nextUrl.searchParams.get("organizationId");
  const access = await requireSetupAgentAccess(gate.user, orgHint);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const active = await getActiveSetupSession(access.organizationId);
  if (!active) {
    return NextResponse.json({ session: null });
  }

  const detail = await loadSessionDetail(gate.user, active.id, access.organizationId);
  if (!detail.ok) {
    return NextResponse.json({ error: detail.error }, { status: detail.status });
  }
  return NextResponse.json(serializeSessionDetail(detail.detail));
}

/** POST — start or resume the organization's single active setup session. */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  let organizationId: string | undefined;
  try {
    const json = (await request.json()) as { organizationId?: string };
    organizationId = json.organizationId;
  } catch {
    // Empty body is fine.
  }

  const result = await startOrGetSetupSession(gate.user, organizationId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const detail = await loadSessionDetail(
    gate.user,
    result.session.id,
    result.session.organizationId,
  );
  if (!detail.ok) {
    return NextResponse.json(
      { session: serializeSession(result.session), created: result.created },
      { status: result.created ? 201 : 200 },
    );
  }

  return NextResponse.json(
    { ...serializeSessionDetail(detail.detail), created: result.created },
    { status: result.created ? 201 : 200 },
  );
}
