import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { requireSession } from "@/lib/rbac";
import { getPosSaleByReceipt } from "@/server/pos/pos-queries";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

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
  if (!(await resolveStoreAccess(gate.user, storeId))) {
    return NextResponse.json(
      { error: "Forbidden", code: "FORBIDDEN" },
      { status: 403 },
    );
  }

  const receiptNumber = request.nextUrl.searchParams.get("receiptNumber") ?? "";
  const result = await getPosSaleByReceipt(gate.user, storeId, receiptNumber);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.status === 404 ? "ORDER_NOT_FOUND" : "FORBIDDEN" },
      { status: result.status },
    );
  }

  return NextResponse.json({ sale: result.sale });
}
