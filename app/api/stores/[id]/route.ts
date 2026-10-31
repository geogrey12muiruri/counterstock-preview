import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  updateStoreBodySchema,
  updateStoreForAdmin,
} from "@/server/tenancy/store-service";

type RouteContext = { params: Promise<{ id: string }> };

/** PATCH /api/stores/[id] — correct store name/code/status. */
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

  const parsed = updateStoreBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid name, code, or status to update." },
      { status: 400 },
    );
  }

  const result = await updateStoreForAdmin(gate.user, id, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ store: result.store });
}
