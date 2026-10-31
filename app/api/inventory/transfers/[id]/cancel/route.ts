import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { cancelTransferBodySchema } from "@/lib/validations/inventory";
import { cancelTransfer } from "@/server/inventory/transfer-commands";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, ctx: Ctx) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await ctx.params;
  let body: { reason?: string } = {};
  try {
    const json: unknown = await request.json();
    const parsed = cancelTransferBodySchema.safeParse(json ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid cancel body." },
        { status: 422 },
      );
    }
    if (parsed.data.reason !== undefined) {
      body = { reason: parsed.data.reason };
    }
  } catch {
    body = {};
  }

  const result = await cancelTransfer(gate.user, id, body);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({ result });
}
