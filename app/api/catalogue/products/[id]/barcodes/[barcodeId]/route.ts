import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { requireSession } from "@/lib/rbac";
import { removeProductBarcode } from "@/server/catalogue/barcode-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
} from "@/server/catalogue/catalogue-http";

type RouteContext = { params: Promise<{ id: string; barcodeId: string }> };

export async function DELETE(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id, barcodeId } = await context.params;
  const storeId =
    request.nextUrl.searchParams.get("storeId") ||
    (await getCurrentStoreIdHint()) ||
    "";
  if (!storeId) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }

  const result = await removeProductBarcode(gate.user, id, barcodeId, storeId);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ ok: true });
}
