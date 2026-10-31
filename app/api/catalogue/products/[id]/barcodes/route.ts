import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { requireSession } from "@/lib/rbac";
import { registerProductBarcodeBodySchema } from "@/lib/validations/barcode";
import {
  listProductBarcodes,
  registerProductBarcode,
} from "@/server/catalogue/barcode-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
  readJsonBody,
} from "@/server/catalogue/catalogue-http";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const storeId =
    request.nextUrl.searchParams.get("storeId") ||
    (await getCurrentStoreIdHint()) ||
    "";
  if (!storeId) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }

  const result = await listProductBarcodes(gate.user, id, storeId);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ barcodes: result.barcodes });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = registerProductBarcodeBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest(
      parsed.error.issues[0]?.message ?? "Invalid barcode registration.",
    );
  }

  const result = await registerProductBarcode(gate.user, id, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ barcode: result.barcode }, { status: 201 });
}
