import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { productLifecycleBodySchema } from "@/lib/validations/catalogue";
import { applyProductLifecycle } from "@/server/catalogue/product-lifecycle-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
  readJsonBody,
} from "@/server/catalogue/catalogue-http";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = productLifecycleBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest(
      "Provide storeId and action (activate|deactivate|discontinue|archive|restore); categoryId only with restore.",
    );
  }

  const { storeId, action, categoryId } = parsed.data;
  const result = await applyProductLifecycle(gate.user, id, {
    storeId,
    action,
    ...(categoryId !== undefined ? { categoryId } : {}),
  });
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ productStatus: result.status });
}
