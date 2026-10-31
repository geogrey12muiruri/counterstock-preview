import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { createCategoryBodySchema } from "@/lib/validations/catalogue";
import {
  createCategory,
  listCategories,
} from "@/server/catalogue/category-service";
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
  const includeArchived =
    request.nextUrl.searchParams.get("includeArchived") === "1";
  const result = await listCategories(gate.user, { storeId, includeArchived });
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ categories: result.categories });
}

export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createCategoryBodySchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest("Provide storeId and a valid category name.");
  }

  const result = await createCategory(gate.user, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ category: result.category }, { status: 201 });
}
