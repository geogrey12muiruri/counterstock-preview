import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  moveCategoryBodySchema,
  updateCategoryBodySchema,
} from "@/lib/validations/catalogue";
import {
  archiveCategory,
  moveCategory,
  updateCategory,
} from "@/server/catalogue/category-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
  readJsonBody,
} from "@/server/catalogue/catalogue-http";

type RouteContext = { params: Promise<{ id: string }> };

const archiveBodySchema = z.object({ storeId: z.string().min(1) });

export async function PATCH(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const json = body.json as { action?: string };

  if (json.action === "archive") {
    const parsed = archiveBodySchema.safeParse(json);
    if (!parsed.success) {
      return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
    }
    const result = await archiveCategory(gate.user, id, parsed.data);
    if (!result.ok) return catalogueErrorResponse(result);
    return NextResponse.json({ category: result.category });
  }

  if (json.action === "move") {
    const parsed = moveCategoryBodySchema.safeParse(json);
    if (!parsed.success) {
      return catalogueBadRequest("storeId and parentId are required.");
    }
    const result = await moveCategory(gate.user, id, parsed.data);
    if (!result.ok) return catalogueErrorResponse(result);
    return NextResponse.json({ category: result.category });
  }

  const parsed = updateCategoryBodySchema.safeParse(json);
  if (!parsed.success) {
    return catalogueBadRequest("Provide storeId and name and/or sortOrder.");
  }
  const result = await updateCategory(gate.user, id, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ category: result.category });
}
