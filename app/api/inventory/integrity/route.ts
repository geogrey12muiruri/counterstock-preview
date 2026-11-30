import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import {
  checkInventoryIntegrity,
  inventoryIntegrityQuerySchema,
} from "@/server/inventory/inventory-integrity-service";

/**
 * GET /api/inventory/integrity?warehouseId=&limit=&skipMovementChain=
 * G26 read-only integrity scan for the active store workspace.
 */
export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const storeId = await getCurrentStoreIdHint();
  if (!storeId) {
    return NextResponse.json(
      { error: "No active store workspace.", code: "FORBIDDEN" },
      { status: 403 },
    );
  }

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = inventoryIntegrityQuerySchema.safeParse(sp);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid integrity query.", code: "INVALID_QUANTITY" },
      { status: 422 },
    );
  }

  const result = await checkInventoryIntegrity(gate.user, storeId, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({ report: result.report });
}
