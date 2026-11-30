import type { PolicyUser } from "@/lib/rbac";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import {
  fail,
  InventoryError,
  type InventoryErrorCode,
} from "@/server/inventory/inventory-errors";
import {
  buildBroadProductSearchOr,
  inventoryRowMatchesQuery,
  scoreInventorySearchMatch,
  tokenizeInventoryQuery,
} from "@/lib/inventory/inventory-search";
import type { ProductListFilterFlags } from "@/lib/catalogue/product-list-filters";
import {
  aggregateProductInventory,
  filterProductInventory,
  productInventoryMetrics,
  type InventoryLocationMetrics,
  type ProductInventorySummary,
} from "@/lib/inventory/product-inventory-summary";

export type { InventoryLocationMetrics, ProductInventorySummary };

export type InventoryBalanceListItem = {
  id: string | null;
  warehouseId: string;
  warehouseName: string;
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  categoryId: string | null;
  categoryName: string | null;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
  trackingPolicy: string;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  reorderPoint: number | null;
  stockStatus: "ok" | "low" | "zero";
  hasOpening: boolean;
};

export type InventoryBalanceDetail = InventoryBalanceListItem & {
  warehouseStatus: string;
  productStatus: string;
  storeEnabled: boolean;
};

export type StockMovementListItem = {
  id: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  reasonCode: string | null;
  notes: string | null;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: string;
  createdBy: { id: string; name: string; email: string };
};

function toErr(e: unknown): {
  ok: false;
  status: number;
  code: InventoryErrorCode;
  error: string;
} {
  if (e instanceof InventoryError) {
    return {
      ok: false,
      status: e.httpStatus,
      code: e.code,
      error: e.message,
    };
  }
  throw e;
}

function dec(n: { toNumber?: () => number } | number | null | undefined): number {
  if (n == null) return 0;
  if (typeof n === "number") return n;
  return Number(n);
}

function stockStatus(
  onHand: number,
  reorderPoint: number | null,
): "ok" | "low" | "zero" {
  if (onHand <= 0) return "zero";
  if (reorderPoint != null && onHand <= reorderPoint) return "low";
  return "ok";
}

function locationMetrics(
  items: InventoryBalanceListItem[],
): InventoryLocationMetrics {
  return {
    locationCount: items.length,
    zeroStockLocations: items.filter((i) => i.quantityOnHand <= 0).length,
    lowStockLocations: items.filter((i) => i.stockStatus === "low").length,
    availableUnits: items.reduce((s, i) => s + i.quantityAvailable, 0),
    reservedUnits: items.reduce((s, i) => s + i.quantityReserved, 0),
  };
}

/**
 * Build the full SKU×warehouse inventory universe for a store (no pagination).
 * Used by location listing and product aggregation.
 */
async function buildInventoryLocationItems(
  storeId: string,
  opts: {
    warehouseId?: string;
    q?: string;
    includeZero?: boolean;
    lowStock?: boolean;
  },
): Promise<InventoryBalanceListItem[]> {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { organizationId: true },
  });
  if (!store) {
    fail("STORE_NOT_FOUND", "Store not found.");
  }

  const warehouseFilter = opts.warehouseId
    ? { id: opts.warehouseId, storeId }
    : { storeId };

  const warehouses = await prisma.warehouse.findMany({
    where: warehouseFilter,
    select: { id: true, name: true },
  });
  if (opts.warehouseId && warehouses.length === 0) {
    fail("WAREHOUSE_NOT_FOUND", "Warehouse not found in this store.");
  }
  const warehouseIds = warehouses.map((w) => w.id);
  const warehouseNameById = new Map(warehouses.map((w) => [w.id, w.name]));

  if (warehouseIds.length === 0) {
    return [];
  }

  const q = opts.q?.trim();
  const searchOr = q ? buildBroadProductSearchOr(q) : undefined;
  const tokens = q ? tokenizeInventoryQuery(q) : [];

  const queryTouchesWarehouse =
    tokens.length > 0 &&
    warehouses.some((w) =>
      tokens.some(
        (t) =>
          w.name.toLowerCase().includes(t.toLowerCase()) ||
          w.name
            .toLowerCase()
            .replace(/[-\s]+/g, "")
            .includes(t.toLowerCase().replace(/[-\s]+/g, "")),
      ),
    );

  // Operational inventory only: active + store-enabled + stocked.
  // Draft/inactive products stay on Products until activated — they must not
  // appear as "Need restocking" or offer Set opening.
  const enabledConfigs = await prisma.productStoreConfiguration.findMany({
    where: {
      storeId,
      enabled: true,
      product: {
        organizationId: store.organizationId,
        type: "stocked",
        status: "active",
        ...(searchOr && !queryTouchesWarehouse ? { OR: searchOr } : {}),
      },
    },
    select: {
      productId: true,
      reorderPoint: true,
      product: {
        select: {
          id: true,
          name: true,
          description: true,
          categoryId: true,
          category: { select: { name: true } },
          unitLabel: true,
          quantityMode: true,
          trackingPolicy: true,
          sku: { select: { id: true, code: true } },
        },
      },
    },
  });

  const skuMeta = new Map<
    string,
    {
      productId: string;
      productName: string;
      description: string | null;
      categoryId: string | null;
      categoryName: string | null;
      skuCode: string;
      unitLabel: string | null;
      quantityMode: "discrete" | "measured";
      trackingPolicy: string;
      reorderPoint: number | null;
    }
  >();
  for (const cfg of enabledConfigs) {
    const sku = cfg.product.sku;
    if (!sku) continue;
    skuMeta.set(sku.id, {
      productId: cfg.product.id,
      productName: cfg.product.name,
      description: cfg.product.description,
      categoryId: cfg.product.categoryId,
      categoryName: cfg.product.category?.name ?? null,
      skuCode: sku.code,
      unitLabel: cfg.product.unitLabel,
      quantityMode: cfg.product.quantityMode,
      trackingPolicy: cfg.product.trackingPolicy,
      reorderPoint: cfg.reorderPoint != null ? dec(cfg.reorderPoint) : null,
    });
  }

  const balances = await prisma.inventoryBalance.findMany({
    where: {
      warehouseId: { in: warehouseIds },
      ...(skuMeta.size > 0
        ? { skuId: { in: [...skuMeta.keys()] } }
        : { skuId: { in: [] } }),
    },
    select: {
      id: true,
      warehouseId: true,
      skuId: true,
      quantityOnHand: true,
      quantityReserved: true,
    },
  });

  const balanceKey = (w: string, s: string) => `${w}:${s}`;
  const balanceByKey = new Map(
    balances.map((b) => [balanceKey(b.warehouseId, b.skuId), b]),
  );

  const openingRows = await prisma.stockMovement.findMany({
    where: {
      warehouseId: { in: warehouseIds },
      skuId: { in: [...skuMeta.keys()] },
      movementType: "OPENING_STOCK",
    },
    select: { warehouseId: true, skuId: true },
    distinct: ["warehouseId", "skuId"],
  });
  const hasOpening = new Set(
    openingRows.map((r) => balanceKey(r.warehouseId, r.skuId)),
  );

  const items: InventoryBalanceListItem[] = [];

  for (const [skuId, meta] of skuMeta) {
    for (const whId of warehouseIds) {
      const key = balanceKey(whId, skuId);
      const bal = balanceByKey.get(key);
      const onHand = bal ? dec(bal.quantityOnHand) : 0;
      const reserved = bal ? dec(bal.quantityReserved) : 0;
      const available = onHand - reserved;

      if (!opts.includeZero && !bal && onHand === 0) {
        continue;
      }
      if (!opts.includeZero && bal && onHand === 0) {
        continue;
      }

      const status = stockStatus(onHand, meta.reorderPoint);
      if (opts.lowStock && status !== "low") continue;

      items.push({
        id: bal?.id ?? null,
        warehouseId: whId,
        warehouseName: warehouseNameById.get(whId) ?? whId,
        skuId,
        skuCode: meta.skuCode,
        productId: meta.productId,
        productName: meta.productName,
        categoryId: meta.categoryId,
        categoryName: meta.categoryName,
        unitLabel: meta.unitLabel,
        quantityMode: meta.quantityMode,
        trackingPolicy: meta.trackingPolicy,
        quantityOnHand: onHand,
        quantityReserved: reserved,
        quantityAvailable: available,
        reorderPoint: meta.reorderPoint,
        stockStatus: status,
        hasOpening: hasOpening.has(key),
      });
    }
  }

  let filtered = items;
  if (q) {
    filtered = items.filter((row) =>
      inventoryRowMatchesQuery(
        {
          productName: row.productName,
          skuCode: row.skuCode,
          warehouseName: row.warehouseName,
          description: skuMeta.get(row.skuId)?.description ?? null,
        },
        q,
      ),
    );
    filtered.sort((a, b) => {
      const scoreDiff =
        scoreInventorySearchMatch(
          {
            productName: b.productName,
            skuCode: b.skuCode,
            warehouseName: b.warehouseName,
            description: skuMeta.get(b.skuId)?.description ?? null,
          },
          q,
        ) -
        scoreInventorySearchMatch(
          {
            productName: a.productName,
            skuCode: a.skuCode,
            warehouseName: a.warehouseName,
            description: skuMeta.get(a.skuId)?.description ?? null,
          },
          q,
        );
      if (scoreDiff !== 0) return scoreDiff;
      const byName = a.productName.localeCompare(b.productName);
      if (byName !== 0) return byName;
      return a.warehouseName.localeCompare(b.warehouseName);
    });
  } else {
    filtered.sort((a, b) => {
      const byName = a.productName.localeCompare(b.productName);
      if (byName !== 0) return byName;
      return a.warehouseName.localeCompare(b.warehouseName);
    });
  }

  return filtered;
}

export async function listInventoryBalances(
  actor: PolicyUser,
  storeId: string,
  opts: {
    warehouseId?: string;
    q?: string;
    includeZero?: boolean;
    lowStock?: boolean;
    page: number;
    pageSize: number;
  },
): Promise<
  | {
      ok: true;
      items: InventoryBalanceListItem[];
      total: number;
      page: number;
      pageSize: number;
      metrics: InventoryLocationMetrics;
    }
  | { ok: false; status: number; code: InventoryErrorCode; error: string }
> {
  try {
    if (!(await canInStore(actor, "stock.read", storeId))) {
      fail("FORBIDDEN", "Forbidden");
    }

    const filtered = await buildInventoryLocationItems(storeId, {
      ...(opts.warehouseId ? { warehouseId: opts.warehouseId } : {}),
      ...(opts.q ? { q: opts.q } : {}),
      ...(opts.includeZero !== undefined
        ? { includeZero: opts.includeZero }
        : {}),
      ...(opts.lowStock !== undefined ? { lowStock: opts.lowStock } : {}),
    });

    const metrics = locationMetrics(filtered);
    const total = filtered.length;
    const start = (opts.page - 1) * opts.pageSize;
    const pageItems = filtered.slice(start, start + opts.pageSize);

    return {
      ok: true,
      items: pageItems,
      total,
      page: opts.page,
      pageSize: opts.pageSize,
      metrics,
    };
  } catch (e) {
    return toErr(e);
  }
}

export async function listInventoryProductSummaries(
  actor: PolicyUser,
  storeId: string,
  opts: {
    warehouseId?: string;
    q?: string;
    filters?: ProductListFilterFlags;
    page: number;
    pageSize: number;
  },
): Promise<
  | {
      ok: true;
      items: ProductInventorySummary[];
      total: number;
      page: number;
      pageSize: number;
      metrics: ReturnType<typeof productInventoryMetrics>;
    }
  | { ok: false; status: number; code: InventoryErrorCode; error: string }
> {
  try {
    if (!(await canInStore(actor, "stock.read", storeId))) {
      fail("FORBIDDEN", "Forbidden");
    }

    // Aggregation universe always includes zero locations so distribution
    // counts (stocked / zero-stock locations) are complete.
    const locations = await buildInventoryLocationItems(storeId, {
      ...(opts.warehouseId ? { warehouseId: opts.warehouseId } : {}),
      ...(opts.q ? { q: opts.q } : {}),
      includeZero: true,
      lowStock: false,
    });

    const skuIds = [...new Set(locations.map((r) => r.skuId))];
    const priced =
      skuIds.length === 0
        ? []
        : await prisma.storeSkuSellPrice.findMany({
            where: { storeId, skuId: { in: skuIds } },
            select: { skuId: true },
          });
    const pricedSkuIds = new Set(priced.map((p) => p.skuId));

    const aggregated = aggregateProductInventory(
      locations.map((row) => ({
        productId: row.productId,
        productName: row.productName,
        skuId: row.skuId,
        skuCode: row.skuCode,
        quantityOnHand: row.quantityOnHand,
        quantityReserved: row.quantityReserved,
        quantityAvailable: row.quantityAvailable,
        hasOpening: row.hasOpening,
        categoryId: row.categoryId,
        categoryName: row.categoryName,
        hasSellPrice: pricedSkuIds.has(row.skuId),
        locationBelowReorder: row.stockStatus === "low",
      })),
    );
    const filtered = filterProductInventory(
      aggregated,
      opts.filters ?? {
        belowReorder: false,
        noOpening: false,
        noPrice: false,
      },
    );
    const metrics = productInventoryMetrics(filtered);
    const total = filtered.length;
    const start = (opts.page - 1) * opts.pageSize;
    const pageItems = filtered.slice(start, start + opts.pageSize);

    return {
      ok: true,
      items: pageItems,
      total,
      page: opts.page,
      pageSize: opts.pageSize,
      metrics,
    };
  } catch (e) {
    return toErr(e);
  }
}

export async function getInventoryBalanceById(
  actor: PolicyUser,
  balanceId: string,
): Promise<
  | { ok: true; balance: InventoryBalanceDetail }
  | { ok: false; status: number; code: InventoryErrorCode; error: string }
> {
  try {
    const bal = await prisma.inventoryBalance.findUnique({
      where: { id: balanceId },
      include: {
        warehouse: { select: { id: true, name: true, storeId: true, status: true } },
        sku: {
          select: {
            id: true,
            code: true,
            organizationId: true,
            product: {
              select: {
                id: true,
                name: true,
                status: true,
                categoryId: true,
                category: { select: { name: true } },
                unitLabel: true,
                quantityMode: true,
                trackingPolicy: true,
              },
            },
          },
        },
      },
    });
    if (!bal) {
      fail("BALANCE_NOT_FOUND", "Inventory balance not found.");
    }

    if (!(await canInStore(actor, "stock.read", bal.warehouse.storeId))) {
      fail("BALANCE_NOT_FOUND", "Inventory balance not found.");
    }

    const storeOrg = await prisma.store.findUnique({
      where: { id: bal.warehouse.storeId },
      select: { organizationId: true },
    });
    if (!storeOrg || bal.sku.organizationId !== storeOrg.organizationId) {
      fail("BALANCE_NOT_FOUND", "Inventory balance not found.");
    }

    const config = await prisma.productStoreConfiguration.findUnique({
      where: {
        productId_storeId: {
          productId: bal.sku.product.id,
          storeId: bal.warehouse.storeId,
        },
      },
      select: { enabled: true, reorderPoint: true },
    });

    const onHand = dec(bal.quantityOnHand);
    const reserved = dec(bal.quantityReserved);
    const reorderPoint =
      config?.reorderPoint != null ? dec(config.reorderPoint) : null;

    const opening = await prisma.stockMovement.findFirst({
      where: {
        warehouseId: bal.warehouseId,
        skuId: bal.skuId,
        movementType: "OPENING_STOCK",
      },
      select: { id: true },
    });

    return {
      ok: true,
      balance: {
        id: bal.id,
        warehouseId: bal.warehouseId,
        warehouseName: bal.warehouse.name,
        warehouseStatus: bal.warehouse.status,
        skuId: bal.skuId,
        skuCode: bal.sku.code,
        productId: bal.sku.product.id,
        productName: bal.sku.product.name,
        categoryId: bal.sku.product.categoryId,
        categoryName: bal.sku.product.category?.name ?? null,
        productStatus: bal.sku.product.status,
        unitLabel: bal.sku.product.unitLabel,
        quantityMode: bal.sku.product.quantityMode,
        trackingPolicy: bal.sku.product.trackingPolicy,
        storeEnabled: config?.enabled === true,
        quantityOnHand: onHand,
        quantityReserved: reserved,
        quantityAvailable: onHand - reserved,
        reorderPoint,
        stockStatus: stockStatus(onHand, reorderPoint),
        hasOpening: Boolean(opening),
      },
    };
  } catch (e) {
    return toErr(e);
  }
}

export async function listMovementsForBalance(
  actor: PolicyUser,
  balanceId: string,
  opts: { page: number; pageSize: number },
): Promise<
  | {
      ok: true;
      items: StockMovementListItem[];
      total: number;
      page: number;
      pageSize: number;
    }
  | { ok: false; status: number; code: InventoryErrorCode; error: string }
> {
  try {
    const bal = await prisma.inventoryBalance.findUnique({
      where: { id: balanceId },
      select: {
        warehouseId: true,
        skuId: true,
        warehouse: { select: { storeId: true } },
      },
    });
    if (!bal) {
      fail("BALANCE_NOT_FOUND", "Inventory balance not found.");
    }

    if (!(await canInStore(actor, "stock.read", bal.warehouse.storeId))) {
      fail("BALANCE_NOT_FOUND", "Inventory balance not found.");
    }

    const where = {
      warehouseId: bal.warehouseId,
      skuId: bal.skuId,
    };

    const [total, rows] = await Promise.all([
      prisma.stockMovement.count({ where }),
      prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (opts.page - 1) * opts.pageSize,
        take: opts.pageSize,
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);

    return {
      ok: true,
      total,
      page: opts.page,
      pageSize: opts.pageSize,
      items: rows.map((m) => ({
        id: m.id,
        movementType: m.movementType,
        quantityDelta: dec(m.quantityDelta),
        quantityBefore: dec(m.quantityBefore),
        quantityAfter: dec(m.quantityAfter),
        reasonCode: m.reasonCode,
        notes: m.notes,
        referenceType: m.referenceType,
        referenceId: m.referenceId,
        createdAt: m.createdAt.toISOString(),
        createdBy: m.createdBy,
      })),
    };
  } catch (e) {
    return toErr(e);
  }
}

/** Resolve balance for warehouse×sku (may be virtual zero with null id). */
export async function resolveBalanceKey(
  actor: PolicyUser,
  warehouseId: string,
  skuId: string,
): Promise<
  | { ok: true; balanceId: string | null; storeId: string }
  | { ok: false; status: number; code: InventoryErrorCode; error: string }
> {
  try {
    const warehouse = await prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { storeId: true },
    });
    if (!warehouse) {
      fail("WAREHOUSE_NOT_FOUND", "Warehouse not found.");
    }
    if (!(await canInStore(actor, "stock.read", warehouse.storeId))) {
      fail("FORBIDDEN", "Forbidden");
    }
    const bal = await prisma.inventoryBalance.findUnique({
      where: {
        warehouseId_skuId: { warehouseId, skuId },
      },
      select: { id: true },
    });
    return {
      ok: true,
      balanceId: bal?.id ?? null,
      storeId: warehouse.storeId,
    };
  } catch (e) {
    return toErr(e);
  }
}
