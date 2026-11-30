import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { generateSetupProposal } from "@/server/setup-agent/proposal-service";
import { loadSessionDetail } from "@/server/setup-agent/session-service";
import { serializeSessionDetail } from "@/server/setup-agent/serialize";

type RouteContext = { params: Promise<{ id: string }> };

/** POST — validate requirements and create an immutable proposal snapshot. */
export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  let organizationId: string | undefined;
  try {
    const json = (await request.json()) as { organizationId?: string };
    organizationId = json.organizationId;
  } catch {
    // optional body
  }

  const result = await generateSetupProposal(gate.user, id, organizationId);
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
  return NextResponse.json(serializeSessionDetail(detail.detail), { status: 201 });
}
