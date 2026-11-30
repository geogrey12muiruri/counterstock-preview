import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { cancelSetupSession } from "@/server/setup-agent/session-service";
import { serializeSession } from "@/server/setup-agent/serialize";

type RouteContext = { params: Promise<{ id: string }> };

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
    // optional
  }

  const result = await cancelSetupSession(gate.user, id, organizationId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ session: serializeSession(result.session) });
}
