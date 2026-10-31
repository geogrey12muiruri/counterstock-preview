import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type { PosProductSearchQuery } from "@/lib/validations/pos";
import { findSkuIdByBarcode } from "@/server/catalogue/barcode-service";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";

export type PosProductHit = {
  skuId: string;
  code: string;
  name: string;
  stocked: boolean;
  unitPrice: number | null;
  available: number | null;
  warehouseId: string;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
  /** Exact SKU/barcode matches auto-add on the till; fuzzy/browse do not. */
  matchKind: "sku_exact" | "barcode_exact" | "fuzzy" | "browse";
};

export type PosProductSearchResult =
  | { ok: true; items: PosProductHit[]; warehouseId: string }
  | { ok: false; status: number; error: string; code: string };

function dec(n: Prisma.Decimal | number): number {
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

async function resolveWarehouseId(
  storeId: string,
  warehouseId: string | undefined,
): Promise<
  | { ok: true; warehouseId: string }
  | { ok: false; status: number; error: string; code: string }
> {
  if (warehouseId) {
    const wh = await prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { id: true, storeId: true, status: true },
    });
    if (!wh || wh.storeId !== storeId) {
      return {
        ok: false,
        status: 404,
        error: "Warehouse not found.",
        code: "WAREHOUSE_NOT_FOUND",
      };
    }
    if (wh.status !== "active") {
      return {
        ok: false,
        status: 409,
        error: "Warehouse is inactive.",
        code: "WAREHOUSE_INACTIVE",
      };
    }
    return { ok: true, warehouseId: wh.id };
  }

  const wh = await prisma.warehouse.findFirst({
    where: { storeId, status: "active" },
    select: { id: true },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  if (!wh) {
    return {
      ok: false,
      status: 404,
      error: "No active warehouse for this store.",
      code: "WAREHOUSE_NOT_FOUND",
    };
  }
  return { ok: true, warehouseId: wh.id };
}

/**
 * Fast till search: exact Sku.code first, then name/code contains.
 * Includes available qty at the warehouse and current store sell price.
 */
export async function searchPosProducts(
  actor: PolicyUser,
  storeId: string,
  query: PosProductSearchQuery,
): Promise<PosProductSearchResult> {
  if (!(await canInStore(actor, "pos.checkout", storeId))) {
    return { ok: false, status: 403, error: "Forbidden", code: "FORBIDDEN" };
  }

  const warehouse = await resolveWarehouseId(storeId, query.warehouseId);
  if (!warehouse.ok) return warehouse;

  const q = query.q.trim();
  const limit = query.limit;

  const sellableWhere: Prisma.SkuWhereInput = {
    product: {
      status: "active",
      isSellable: true,
      storeConfigs: {
        some: { storeId, enabled: true, salesEnabled: true },
      },
    },
  };

  type SkuRow = {
    id: string;
    code: string;
    product: {
      name: string;
      type: string;
      unitLabel: string | null;
      quantityMode: "discrete" | "measured";
    };
  };

  const skuSelect = {
    id: true,
    code: true,
    product: {
      select: {
        name: true,
        type: true,
        unitLabel: true,
        quantityMode: true,
      },
    },
  } as const;

  let skus: SkuRow[] = [];
  const matchKindBySku = new Map<string, PosProductHit["matchKind"]>();

  if (q.length > 0) {
    const store = await prisma.store.findUnique({
      where: { id: storeId },
      select: { organizationId: true },
    });

    const exact = await prisma.sku.findMany({
      where: {
        ...sellableWhere,
        code: { equals: q, mode: "insensitive" },
      },
      select: skuSelect,
      take: limit,
    });
    for (const s of exact) matchKindBySku.set(s.id, "sku_exact");

    let barcodeHits: SkuRow[] = [];
    if (exact.length === 0 && store) {
      const barcodeSkuId = await findSkuIdByBarcode(
        prisma,
        store.organizationId,
        q,
      );
      if (barcodeSkuId) {
        barcodeHits = await prisma.sku.findMany({
          where: { ...sellableWhere, id: barcodeSkuId },
          select: skuSelect,
          take: 1,
        });
        for (const s of barcodeHits) matchKindBySku.set(s.id, "barcode_exact");
      }
    }

    const primary = [...exact, ...barcodeHits];
    const remaining = Math.max(0, limit - primary.length);
    let fuzzy: SkuRow[] = [];
    if (remaining > 0) {
      fuzzy = await prisma.sku.findMany({
        where: {
          ...sellableWhere,
          id: { notIn: primary.map((s) => s.id) },
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            { product: { name: { contains: q, mode: "insensitive" } } },
          ],
        },
        select: skuSelect,
        orderBy: { code: "asc" },
        take: remaining,
      });
      for (const s of fuzzy) matchKindBySku.set(s.id, "fuzzy");
    }
    skus = [...primary, ...fuzzy];
  } else {
    skus = await prisma.sku.findMany({
      where: sellableWhere,
      select: skuSelect,
      orderBy: { code: "asc" },
      take: limit,
    });
    for (const s of skus) matchKindBySku.set(s.id, "browse");
  }

  if (skus.length === 0) {
    return { ok: true, items: [], warehouseId: warehouse.warehouseId };
  }

  const skuIds = skus.map((s) => s.id);
  const [prices, balances] = await Promise.all([
    prisma.storeSkuSellPrice.findMany({
      where: { storeId, skuId: { in: skuIds } },
      select: { skuId: true, unitPrice: true },
    }),
    prisma.inventoryBalance.findMany({
      where: {
        warehouseId: warehouse.warehouseId,
        skuId: { in: skuIds },
      },
      select: {
        skuId: true,
        quantityOnHand: true,
        quantityReserved: true,
      },
    }),
  ]);

  const priceBySku = new Map(
    prices.map((p) => [p.skuId, dec(p.unitPrice)] as const),
  );
  const balBySku = new Map(
    balances.map((b) => {
      const available = dec(b.quantityOnHand) - dec(b.quantityReserved);
      return [b.skuId, available] as const;
    }),
  );

  const items: PosProductHit[] = skus.map((s) => {
    const stocked = s.product.type === "stocked";
    return {
      skuId: s.id,
      code: s.code,
      name: s.product.name,
      stocked,
      unitPrice: priceBySku.get(s.id) ?? null,
      available: stocked ? (balBySku.get(s.id) ?? 0) : null,
      warehouseId: warehouse.warehouseId,
      unitLabel: s.product.unitLabel,
      quantityMode: s.product.quantityMode,
      matchKind: matchKindBySku.get(s.id) ?? "fuzzy",
    };
  });

  return { ok: true, items, warehouseId: warehouse.warehouseId };
}
