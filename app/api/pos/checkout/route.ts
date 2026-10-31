import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { requireSession } from "@/lib/rbac";
import {
  mapPosCheckoutValidationError,
  posCheckoutBodySchema,
} from "@/lib/validations/pos";
import { completePosSale } from "@/server/pos/pos-checkout";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

export async function POST(request: NextRequest) {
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

  const parsed = posCheckoutBodySchema.safeParse(json);
  if (!parsed.success) {
    const mapped = mapPosCheckoutValidationError(parsed.error);
    return NextResponse.json(
      { error: mapped.error, code: mapped.code },
      { status: 422 },
    );
  }

  const result = await completePosSale(gate.user, storeId, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({ result }, { status: 201 });
}
