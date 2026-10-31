import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { inventoryListQuerySchema } from "@/lib/validations/inventory";
import { listInventoryBalances } from "@/server/inventory/inventory-balance-queries";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

/**
 * GET /api/inventory?warehouseId=&q=&includeZero=&lowStock=&page=&pageSize=
 * Store scope from active workspace cookie; never trust client storeId alone.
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

  const access = await resolveStoreAccess(gate.user, storeId);
  if (!access) {
    return NextResponse.json(
      { error: "Forbidden", code: "FORBIDDEN" },
      { status: 403 },
    );
  }

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = inventoryListQuerySchema.safeParse(sp);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid inventory list query.", code: "INVALID_QUANTITY" },
      { status: 422 },
    );
  }

  const result = await listInventoryBalances(gate.user, storeId, {
    ...(parsed.data.warehouseId ? { warehouseId: parsed.data.warehouseId } : {}),
    ...(parsed.data.q ? { q: parsed.data.q } : {}),
    includeZero: parsed.data.includeZero ?? false,
    lowStock: parsed.data.lowStock ?? false,
    page: parsed.data.page,
    pageSize: parsed.data.pageSize,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({
    items: result.items,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    metrics: result.metrics,
  });
}
