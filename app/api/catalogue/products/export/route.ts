import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { exportProductsCsv } from "@/server/catalogue/product-import-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
} from "@/server/catalogue/catalogue-http";

/** GET /api/catalogue/products/export?storeId=&showAll=1 */
export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const storeId = request.nextUrl.searchParams.get("storeId");
  if (!storeId) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }
  const showAll = request.nextUrl.searchParams.get("showAll") === "1";

  const result = await exportProductsCsv(gate.user, { storeId, showAll });
  if (!result.ok) return catalogueErrorResponse(result);

  return new NextResponse(result.csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
    },
  });
}
