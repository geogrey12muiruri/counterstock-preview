import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { requireSession } from "@/lib/rbac";
import {
  createPurchaseOrderBodySchema,
  purchaseOrderListQuerySchema,
} from "@/lib/validations/purchasing";
import { createPurchaseOrder } from "@/server/purchasing/purchase-order-commands";
import { listPurchaseOrders } from "@/server/purchasing/purchase-order-queries";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

async function activeStoreId() {
  return getCurrentStoreIdHint();
}

export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const storeId = await activeStoreId();
  if (!storeId) {
    return NextResponse.json(
      { error: "No active store workspace.", code: "FORBIDDEN" },
      { status: 403 },
    );
  }
  if (!(await resolveStoreAccess(gate.user, storeId))) {
    return NextResponse.json(
      { error: "Forbidden", code: "FORBIDDEN" },
      { status: 403 },
    );
  }

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = purchaseOrderListQuerySchema.safeParse(sp);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query." },
      { status: 422 },
    );
  }

  const result = await listPurchaseOrders(gate.user, storeId, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    items: result.items,
    total: result.total,
    page: parsed.data.page,
    pageSize: parsed.data.pageSize,
  });
}

export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const storeId = await activeStoreId();
  if (!storeId) {
    return NextResponse.json(
      { error: "No active store workspace.", code: "FORBIDDEN" },
      { status: 403 },
    );
  }
  if (!(await resolveStoreAccess(gate.user, storeId))) {
    return NextResponse.json(
      { error: "Forbidden", code: "FORBIDDEN" },
      { status: 403 },
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createPurchaseOrderBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid purchase order." },
      { status: 422 },
    );
  }

  const result = await createPurchaseOrder(gate.user, storeId, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({ result }, { status: 201 });
}
