import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { updateProductBodySchema } from "@/lib/validations/catalogue";
import { updateProduct } from "@/server/catalogue/product-service";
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

  const parsed = updateProductBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest(
      "Provide storeId and at least one product field to update.",
    );
  }

  const result = await updateProduct(gate.user, id, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ product: result.product });
}
