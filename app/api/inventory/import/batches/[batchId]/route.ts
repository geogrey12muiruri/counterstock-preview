import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { getInventoryImportBatch } from "@/server/inventory/inventory-import-service";

type RouteContext = { params: Promise<{ batchId: string }> };

/** GET /api/inventory/import/batches/:batchId?storeId=… */
export async function GET(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { batchId } = await context.params;
  const storeId = request.nextUrl.searchParams.get("storeId") ?? "";
  if (!storeId) {
    return NextResponse.json({ error: "storeId is required." }, { status: 400 });
  }

  const result = await getInventoryImportBatch(gate.user, { storeId, batchId });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }
  return NextResponse.json({ report: result.report });
}
