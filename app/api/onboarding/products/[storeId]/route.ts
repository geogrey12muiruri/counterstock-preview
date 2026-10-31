import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { badRequestResponse } from "@/lib/api/http-responses";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  createFirstProductForOnboarding,
  OPENING_STOCK_QUANTITY_MESSAGE,
} from "@/server/onboarding/first-product";

const PRODUCT_NAME_MESSAGE = "Product name is required.";

/** Omitted, null or "" → no opening stock; otherwise a positive whole number. */
const openingStockQuantitySchema = z.unknown().transform((value, ctx) => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: OPENING_STOCK_QUANTITY_MESSAGE,
  });
  return z.NEVER;
});

const bodySchema = z.object({
  name: z
    .string({
      required_error: PRODUCT_NAME_MESSAGE,
      invalid_type_error: PRODUCT_NAME_MESSAGE,
    })
    .trim()
    .min(1, PRODUCT_NAME_MESSAGE)
    .max(200, "Product name must be 200 characters or fewer."),
  openingStockQuantity: openingStockQuantitySchema,
  /** Optional client assertion; a mismatch with the store's organization → 409. */
  organizationId: z.string().min(1).optional(),
});

type RouteContext = { params: Promise<{ storeId: string }> };

/**
 * POST /api/onboarding/products/:storeId
 *
 * `storeId` is a selector only — access, organization and permissions are
 * resolved server-side by the orchestration. Responds 201 once the product is
 * active and enabled, with `openingStock.status` = skipped | initialized | failed.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const { storeId } = await context.params;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return badRequestResponse("Invalid JSON body.");
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return badRequestResponse(
      parsed.error.issues[0]?.message ?? "Invalid product input.",
    );
  }

  const result = await createFirstProductForOnboarding(gate.user, storeId, {
    name: parsed.data.name,
    openingStockQuantity: parsed.data.openingStockQuantity,
    organizationId: parsed.data.organizationId,
  });
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        ...(result.code ? { code: result.code } : {}),
        ...(result.productId ? { productId: result.productId } : {}),
      },
      { status: result.status },
    );
  }

  return NextResponse.json(
    { product: result.product, openingStock: result.openingStock },
    { status: 201 },
  );
}
