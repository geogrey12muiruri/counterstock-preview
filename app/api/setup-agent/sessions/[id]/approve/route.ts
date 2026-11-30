import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { approveSetupProposal } from "@/server/setup-agent/proposal-service";
import { loadSessionDetail } from "@/server/setup-agent/session-service";
import { serializeSessionDetail } from "@/server/setup-agent/serialize";

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  proposalId: z.string().min(1),
  version: z.number().int().positive(),
  organizationId: z.string().min(1).optional(),
});

export async function POST(request: NextRequest, context: RouteContext) {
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

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide proposalId and version." },
      { status: 400 },
    );
  }

  const result = await approveSetupProposal(
    gate.user,
    id,
    parsed.data.proposalId,
    parsed.data.version,
    parsed.data.organizationId,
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
