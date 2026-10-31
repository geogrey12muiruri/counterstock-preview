import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { changeSkuCodeBodySchema } from "@/lib/validations/catalogue";
import { changeSkuCode } from "@/server/catalogue/product-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
  readJsonBody,
} from "@/server/catalogue/catalogue-http";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = changeSkuCodeBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest(
      "Provide storeId and a valid SKU code.",
      "SKU_CODE_INVALID",
    );
  }

  const result = await changeSkuCode(gate.user, id, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ skuCode: result.skuCode });
}
