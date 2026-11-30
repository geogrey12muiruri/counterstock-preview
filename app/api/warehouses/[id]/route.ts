import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { updateWarehouseBodySchema } from "@/lib/validations/warehouse";
import {
  deleteWarehouse,
  updateWarehouse,
} from "@/server/inventory/warehouse-service";

type RouteContext = { params: Promise<{ id: string }> };

function errorBody(result: {
  error: string;
  code?: string;
  blockers?: string[];
  details?: unknown;
}) {
  return {
    error: result.error,
    ...(result.code ? { code: result.code } : {}),
    ...(result.blockers ? { blockers: result.blockers } : {}),
    ...(result.details ? { details: result.details } : {}),
  };
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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

  const parsed = updateWarehouseBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid warehouse update." }, { status: 400 });
  }

  const result = await updateWarehouse(gate.user, id, parsed.data);
  if (!result.ok) {
    return NextResponse.json(errorBody(result), { status: result.status });
  }
  return NextResponse.json({ warehouse: result.warehouse });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const result = await deleteWarehouse(gate.user, id);
  if (!result.ok) {
    return NextResponse.json(errorBody(result), { status: result.status });
  }
  return NextResponse.json({ ok: true, warehouse: result.warehouse });
}
