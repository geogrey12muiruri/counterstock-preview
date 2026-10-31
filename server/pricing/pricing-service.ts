import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type { SetStoreSkuPriceBody } from "@/lib/validations/pricing";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";

export type StoreSkuPriceRow = {
  id: string;
  storeId: string;
  skuId: string;
  unitPrice: number;
  createdAt: string;
  updatedAt: string;
};

export type ResolveSellingPriceResult =
  | {
      ok: true;
      storeId: string;
      skuId: string;
      /** null when no current store price is configured — sales may continue manually. */
      unitPrice: number | null;
      price: StoreSkuPriceRow | null;
    }
  | { ok: false; status: number; error: string };

export type PriceMutationResult =
  | { ok: true; price: StoreSkuPriceRow }
  | { ok: false; status: number; error: string };

export type ClearPriceResult =
  | { ok: true; cleared: boolean }
  | { ok: false; status: number; error: string };

function dec(n: Prisma.Decimal | number): number {
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

function mapPrice(row: {
  id: string;
  storeId: string;
  skuId: string;
  unitPrice: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}): StoreSkuPriceRow {
  return {
    id: row.id,
    storeId: row.storeId,
    skuId: row.skuId,
    unitPrice: dec(row.unitPrice),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Unauthenticated / internal lookup — no RBAC.
 * Prefer resolveSellingPrice for API and UI defaulting.
 */
export async function getCurrentStoreSkuPrice(
  storeId: string,
  skuId: string,
): Promise<StoreSkuPriceRow | null> {
  const row = await prisma.storeSkuSellPrice.findUnique({
    where: { storeId_skuId: { storeId, skuId } },
  });
  return row ? mapPrice(row) : null;
}

/**
 * Resolve the current Store × SKU selling price.
 * Missing price returns unitPrice: null — does not throw or block sales.
 */
export async function resolveSellingPrice(
  actor: PolicyUser,
  storeId: string,
  skuId: string,
): Promise<ResolveSellingPriceResult> {
  if (!(await canInStore(actor, "pricing.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true, organizationId: true },
  });
  if (!store) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  const sku = await prisma.sku.findFirst({
    where: { id: skuId, organizationId: store.organizationId },
    select: { id: true, organizationId: true },
  });
  if (!sku) {
    return { ok: false, status: 404, error: "SKU not found." };
  }

  const price = await getCurrentStoreSkuPrice(storeId, skuId);
  return {
    ok: true,
    storeId,
    skuId,
    unitPrice: price?.unitPrice ?? null,
    price,
  };
}

/**
 * Create or update the current selling price for Store × SKU.
 * Does not mutate historical SalesOrderLine.unitPrice values.
 */
export async function setStoreSkuPrice(
  actor: PolicyUser,
  input: SetStoreSkuPriceBody,
): Promise<PriceMutationResult> {
  if (!(await canInStore(actor, "pricing.write", input.storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  if (!(input.unitPrice > 0)) {
    return {
      ok: false,
      status: 400,
      error: "Unit price must be greater than zero.",
    };
  }

  const store = await prisma.store.findUnique({
    where: { id: input.storeId },
    select: { id: true, organizationId: true },
  });
  if (!store) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  const sku = await prisma.sku.findFirst({
    where: { id: input.skuId, organizationId: store.organizationId },
    select: { id: true },
  });
  if (!sku) {
    return { ok: false, status: 404, error: "SKU not found." };
  }

  const unitPrice = new Prisma.Decimal(input.unitPrice);

  try {
    const row = await prisma.storeSkuSellPrice.upsert({
      where: {
        storeId_skuId: { storeId: input.storeId, skuId: input.skuId },
      },
      create: {
        organizationId: store.organizationId,
        storeId: input.storeId,
        skuId: input.skuId,
        unitPrice,
      },
      update: { unitPrice },
    });
    return { ok: true, price: mapPrice(row) };
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      return {
        ok: false,
        status: 409,
        error: "A current price already exists for this store and SKU.",
      };
    }
    throw e;
  }
}

/**
 * Remove the configured current price. Sales fall back to manual unitPrice.
 * Does not alter products, SKUs, inventory, or historical order lines.
 */
export async function clearStoreSkuPrice(
  actor: PolicyUser,
  storeId: string,
  skuId: string,
): Promise<ClearPriceResult> {
  if (!(await canInStore(actor, "pricing.write", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { organizationId: true },
  });
  if (!store) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  const sku = await prisma.sku.findFirst({
    where: { id: skuId, organizationId: store.organizationId },
    select: { id: true },
  });
  if (!sku) {
    return { ok: false, status: 404, error: "SKU not found." };
  }

  const existing = await prisma.storeSkuSellPrice.findUnique({
    where: { storeId_skuId: { storeId, skuId } },
    select: { id: true },
  });
  if (!existing) {
    return { ok: true, cleared: false };
  }

  await prisma.storeSkuSellPrice.delete({ where: { id: existing.id } });
  return { ok: true, cleared: true };
}
