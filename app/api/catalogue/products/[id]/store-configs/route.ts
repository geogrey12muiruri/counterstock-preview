import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  enableProductForStoreBodySchema,
  updateStoreConfigBodySchema,
} from "@/lib/validations/catalogue";
import {
  enableProductForStore,
  getProductStoreConfiguration,
  updateProductStoreConfiguration,
} from "@/server/catalogue/store-config-service";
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

  const { id: productId } = await context.params;
  const storeId = request.nextUrl.searchParams.get("storeId");
  if (!storeId) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }

  const result = await getProductStoreConfiguration(
    gate.user,
    productId,
    storeId,
  );
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ config: result.config });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id: productId } = await context.params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = enableProductForStoreBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }

  const result = await enableProductForStore(gate.user, productId, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ config: result.config }, { status: 201 });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id: productId } = await context.params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateStoreConfigBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest(
      "Provide storeId and at least one configuration field.",
    );
  }

  const result = await updateProductStoreConfiguration(
    gate.user,
    productId,
    parsed.data.storeId,
    parsed.data,
  );
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ config: result.config });
}
