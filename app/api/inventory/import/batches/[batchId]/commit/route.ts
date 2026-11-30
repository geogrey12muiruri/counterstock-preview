import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { resumeInventoryImport } from "@/server/inventory/inventory-import-service";

type RouteContext = { params: Promise<{ batchId: string }> };

const bodySchema = z.object({
  storeId: z.string().min(1),
});

/** POST /api/inventory/import/batches/:batchId/commit — resume eligible rows. */
export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { batchId } = await context.params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "storeId is required." }, { status: 400 });
  }

  const result = await resumeInventoryImport(gate.user, {
    storeId: parsed.data.storeId,
    batchId,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }
  return NextResponse.json({ report: result.report });
}
