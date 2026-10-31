import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { getCurrentStoreIdHint } from "@/lib/auth/post-login-path";
import { requireSession } from "@/lib/rbac";
import { resolveBarcodeQuerySchema } from "@/lib/validations/barcode";
import { resolveBarcode } from "@/server/catalogue/barcode-service";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const storeId = sp.storeId || (await getCurrentStoreIdHint()) || "";
  const parsed = resolveBarcodeQuerySchema.safeParse({ ...sp, storeId });
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid barcode query.",
        code: "VALIDATION_FAILED",
      },
      { status: 422 },
    );
  }

  if (!(await resolveStoreAccess(gate.user, parsed.data.storeId))) {
    return NextResponse.json(
      { error: "Forbidden", code: "FORBIDDEN" },
      { status: 403 },
    );
  }

  const result = await resolveBarcode(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({ item: result.item });
}
