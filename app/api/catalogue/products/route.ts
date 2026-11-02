import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { createProductBodySchema } from "@/lib/validations/catalogue";
import {
  createProduct,
  listProducts,
} from "@/server/catalogue/product-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
  readJsonBody,
} from "@/server/catalogue/catalogue-http";

export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const storeId = request.nextUrl.searchParams.get("storeId");
  if (!storeId) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }
  const showAll = request.nextUrl.searchParams.get("showAll") === "1";

  const result = await listProducts(gate.user, { storeId, showAll });
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ products: result.products });
}

export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createProductBodySchema.safeParse(body.json);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const detail = first
      ? `${first.path.length ? `${first.path.join(".")}: ` : ""}${first.message}`
      : null;
    return catalogueBadRequest(
      detail ??
        "Provide storeId and a valid product name (and optional SKU).",
    );
  }

  const result = await createProduct(gate.user, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ product: result.product }, { status: 201 });
}
