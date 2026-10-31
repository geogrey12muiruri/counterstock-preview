import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { createWarehouseBodySchema } from "@/lib/validations/warehouse";
import {
  createWarehouse,
  listWarehousesForStore,
} from "@/server/inventory/warehouse-service";

type RouteContext = { params: Promise<{ id: string }> };

/** GET/POST /api/stores/[id]/warehouses — storeId is the dynamic `id` segment. */
export async function GET(_request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id: storeId } = await context.params;
  const result = await listWarehousesForStore(gate.user, storeId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ warehouses: result.warehouses });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id: storeId } = await context.params;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createWarehouseBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid warehouse name (and type)." },
      { status: 400 },
    );
  }

  const result = await createWarehouse(gate.user, storeId, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ warehouse: result.warehouse }, { status: 201 });
}
