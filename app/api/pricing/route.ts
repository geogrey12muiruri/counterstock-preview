import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  clearStoreSkuPriceBodySchema,
  pricingLookupQuerySchema,
  setStoreSkuPriceBodySchema,
} from "@/lib/validations/pricing";
import {
  clearStoreSkuPrice,
  resolveSellingPrice,
  setStoreSkuPrice,
} from "@/server/pricing/pricing-service";

/**
 * GET /api/pricing?storeId=&skuId=
 * Returns current Store × SKU sell price (unitPrice null if unset).
 */
export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = pricingLookupQuerySchema.safeParse(sp);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query." },
      { status: 422 },
    );
  }

  const result = await resolveSellingPrice(
    gate.user,
    parsed.data.storeId,
    parsed.data.skuId,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    storeId: result.storeId,
    skuId: result.skuId,
    unitPrice: result.unitPrice,
    price: result.price,
  });
}

/**
 * PUT /api/pricing — create or update current Store × SKU sell price.
 */
export async function PUT(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = setStoreSkuPriceBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid price." },
      { status: 422 },
    );
  }

  const result = await setStoreSkuPrice(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ price: result.price });
}

/**
 * DELETE /api/pricing — clear current Store × SKU sell price.
 * Body or query: storeId + skuId.
 */
export async function DELETE(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  let storeId: string | undefined;
  let skuId: string | undefined;

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  if (sp.storeId || sp.skuId) {
    storeId = sp.storeId;
    skuId = sp.skuId;
  } else {
    try {
      const json = (await request.json()) as Record<string, unknown>;
      storeId = typeof json.storeId === "string" ? json.storeId : undefined;
      skuId = typeof json.skuId === "string" ? json.skuId : undefined;
    } catch {
      return NextResponse.json(
        { error: "storeId and skuId are required." },
        { status: 400 },
      );
    }
  }

  const parsed = clearStoreSkuPriceBodySchema.safeParse({ storeId, skuId });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 422 },
    );
  }

  const result = await clearStoreSkuPrice(
    gate.user,
    parsed.data.storeId,
    parsed.data.skuId,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ cleared: result.cleared });
}
