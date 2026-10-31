import { Prisma } from "@prisma/client";
import type {
  ProductStatus,
  ProductType,
  TrackingPolicy,
} from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import { prisma } from "@/server/db/client";
import { getCurrentStoreSkuPrice } from "@/server/pricing/pricing-service";
import { canInStore } from "@/server/tenancy/store-access";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";

function dec(n: Prisma.Decimal | number | null | undefined): number {
  if (n == null) return 0;
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

/** Same location health rule as inventory balances (on-hand × reorder point). */
function stockStatus(
  onHand: number,
  reorderPoint: number | null,
): "ok" | "low" | "zero" {
  if (onHand <= 0) return "zero";
  if (reorderPoint != null && onHand <= reorderPoint) return "low";
  return "ok";
}

export type ProductHubIdentity = {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
  type: ProductType;
  status: ProductStatus;
  categoryId: string | null;
  categoryName: string | null;
  trackingPolicy: TrackingPolicy;
  isSellable: boolean;
  isPurchasable: boolean;
  skuId: string | null;
  skuCode: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProductHubStoreConfig = {
  storeId: string;
  storeName: string;
  storeCode: string | null;
  isActiveStore: boolean;
  enabled: boolean;
  salesEnabled: boolean;
  purchasingEnabled: boolean;
  reorderPoint: number | null;
  reorderQuantity: number | null;
};

export type ProductHubWarehouseStock = {
  balanceId: string;
  warehouseId: string;
  warehouseName: string;
  warehouseStatus: string;
  /** Location stock health — Zero / Low / OK (not warehouse lifecycle). */
  stockStatus: "ok" | "low" | "zero";
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
};

export type ProductHubMovement = {
  id: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  reasonCode: string | null;
  notes: string | null;
  warehouseId: string;
  warehouseName: string;
  createdAt: string;
  createdByName: string;
};

/** Current Store × SKU sell price for the active store (composition only). */
export type ProductHubPricing = {
  canRead: boolean;
  canWrite: boolean;
  /** null when no current price is configured for this store + SKU. */
  unitPrice: number | null;
  updatedAt: string | null;
};

/** Minimal purchasing composition for the active store. */
export type ProductHubPurchasing = {
  canRead: boolean;
  /** Latest unitCost from a received PO line for this SKU in the store. */
  lastReceivedUnitCost: number | null;
  /** Open POs (ORDERED / PARTIALLY_RECEIVED) that include this SKU. */
  openPurchaseOrderCount: number;
};

export type ProductHubDetail = {
  product: ProductHubIdentity;
  activeStoreId: string;
  canReadStock: boolean;
  /** catalog.write — barcode registration and other catalogue mutations. */
  canWriteCatalogue: boolean;
  inventory: {
    totalOnHand: number;
    totalReserved: number;
    totalAvailable: number;
    warehouses: ProductHubWarehouseStock[];
  } | null;
  storeConfigs: ProductHubStoreConfig[];
  pricing: ProductHubPricing;
  purchasing: ProductHubPurchasing;
  movements: {
    items: ProductHubMovement[];
    total: number;
    page: number;
    pageSize: number;
  } | null;
};

export type ProductHubResult =
  | { ok: true; hub: ProductHubDetail }
  | CatalogueFailure;

export type ProductHubQueryOpts = {
  storeId: string;
  movementsPage?: number;
  movementsPageSize?: number;
};

async function loadActiveStorePricing(
  actor: PolicyUser,
  storeId: string,
  skuId: string | null,
): Promise<ProductHubPricing> {
  const canRead = await canInStore(actor, "pricing.read", storeId);
  const canWrite = await canInStore(actor, "pricing.write", storeId);

  if (!canRead || !skuId) {
    return {
      canRead,
      canWrite,
      unitPrice: null,
      updatedAt: null,
    };
  }

  const price = await getCurrentStoreSkuPrice(storeId, skuId);
  return {
    canRead,
    canWrite,
    unitPrice: price?.unitPrice ?? null,
    updatedAt: price?.updatedAt ?? null,
  };
}

async function loadActiveStorePurchasing(
  actor: PolicyUser,
  storeId: string,
  skuId: string | null,
): Promise<ProductHubPurchasing> {
  const canRead = await canInStore(actor, "purchasing.read", storeId);
  if (!canRead || !skuId) {
    return {
      canRead,
      lastReceivedUnitCost: null,
      openPurchaseOrderCount: 0,
    };
  }

  const [lastReceiptLine, openPurchaseOrderCount] = await Promise.all([
    prisma.purchaseReceiptLine.findFirst({
      where: {
        purchaseOrderLine: {
          skuId,
          purchaseOrder: { storeId },
        },
      },
      orderBy: { purchaseReceipt: { receivedAt: "desc" } },
      select: {
        purchaseOrderLine: { select: { unitCost: true } },
      },
    }),
    prisma.purchaseOrder.count({
      where: {
        storeId,
        status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] },
        lines: { some: { skuId } },
      },
    }),
  ]);

  return {
    canRead,
    lastReceivedUnitCost:
      lastReceiptLine != null
        ? dec(lastReceiptLine.purchaseOrderLine.unitCost)
        : null,
    openPurchaseOrderCount,
  };
}

/**
 * Read composition for Product Hub — global product identity + store configs
 * + active-store warehouse balances / movements + current store sell price.
 * Does not own inventory or pricing mutation logic.
 */
export async function getProductHubDetail(
  actor: PolicyUser,
  productId: string,
  opts: ProductHubQueryOpts,
): Promise<ProductHubResult> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: opts.storeId,
    need: "catalog.read",
  });
  if (!ctx.ok) return ctx;
  const organizationId = ctx.organizationId;

  const page = Math.max(1, opts.movementsPage ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.movementsPageSize ?? 25));

  const product = await prisma.product.findFirst({
    where: {
      id: productId,
      organizationId,
    },
    include: {
      category: { select: { id: true, name: true } },
      sku: { select: { id: true, code: true } },
    },
  });

  if (!product) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const configs = await prisma.productStoreConfiguration.findMany({
    where: {
      productId,
      store: { organizationId },
    },
    include: {
      store: { select: { id: true, name: true, code: true } },
    },
    orderBy: { store: { name: "asc" } },
  });

  const storeConfigs: ProductHubStoreConfig[] = [];
  for (const cfg of configs) {
    if (!(await canInStore(actor, "catalog.read", cfg.storeId))) {
      continue;
    }
    storeConfigs.push({
      storeId: cfg.storeId,
      storeName: cfg.store.name,
      storeCode: cfg.store.code,
      isActiveStore: cfg.storeId === opts.storeId,
      enabled: cfg.enabled,
      salesEnabled: cfg.salesEnabled,
      purchasingEnabled: cfg.purchasingEnabled,
      reorderPoint:
        cfg.reorderPoint != null ? dec(cfg.reorderPoint) : null,
      reorderQuantity:
        cfg.reorderQuantity != null ? dec(cfg.reorderQuantity) : null,
    });
  }

  const identity: ProductHubIdentity = {
    id: product.id,
    name: product.name,
    description: product.description,
    brand: product.brand,
    unitLabel: product.unitLabel,
    quantityMode: product.quantityMode,
    type: product.type,
    status: product.status,
    categoryId: product.categoryId,
    categoryName: product.category?.name ?? null,
    trackingPolicy: product.trackingPolicy,
    isSellable: product.isSellable,
    isPurchasable: product.isPurchasable,
    skuId: product.sku?.id ?? null,
    skuCode: product.sku?.code ?? null,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };

  const pricing = await loadActiveStorePricing(
    actor,
    opts.storeId,
    product.sku?.id ?? null,
  );
  const purchasing = await loadActiveStorePurchasing(
    actor,
    opts.storeId,
    product.sku?.id ?? null,
  );

  const canReadStock = await canInStore(actor, "stock.read", opts.storeId);
  const canWriteCatalogue = await canInStore(
    actor,
    "catalog.write",
    opts.storeId,
  );

  if (!canReadStock || !product.sku) {
    return {
      ok: true,
      hub: {
        product: identity,
        activeStoreId: opts.storeId,
        canReadStock,
        canWriteCatalogue,
        inventory: null,
        storeConfigs,
        pricing,
        purchasing,
        movements: null,
      },
    };
  }

  const skuId = product.sku.id;

  const balances = await prisma.inventoryBalance.findMany({
    where: {
      skuId,
      warehouse: { storeId: opts.storeId },
    },
    include: {
      warehouse: {
        select: { id: true, name: true, status: true },
      },
    },
    orderBy: { warehouse: { name: "asc" } },
  });

  const activeReorderPoint =
    storeConfigs.find((c) => c.isActiveStore)?.reorderPoint ?? null;

  const warehouses: ProductHubWarehouseStock[] = balances.map((b) => {
    const onHand = dec(b.quantityOnHand);
    const reserved = dec(b.quantityReserved);
    return {
      balanceId: b.id,
      warehouseId: b.warehouseId,
      warehouseName: b.warehouse.name,
      warehouseStatus: b.warehouse.status,
      stockStatus: stockStatus(onHand, activeReorderPoint),
      quantityOnHand: onHand,
      quantityReserved: reserved,
      quantityAvailable: onHand - reserved,
    };
  });

  const totalOnHand = warehouses.reduce((s, w) => s + w.quantityOnHand, 0);
  const totalReserved = warehouses.reduce((s, w) => s + w.quantityReserved, 0);
  const totalAvailable = warehouses.reduce(
    (s, w) => s + w.quantityAvailable,
    0,
  );

  const movementWhere = {
    skuId,
    warehouse: { storeId: opts.storeId },
  };

  const [movementTotal, movementRows] = await Promise.all([
    prisma.stockMovement.count({ where: movementWhere }),
    prisma.stockMovement.findMany({
      where: movementWhere,
      include: {
        warehouse: { select: { id: true, name: true } },
        createdBy: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const movements: ProductHubMovement[] = movementRows.map((m) => ({
    id: m.id,
    movementType: m.movementType,
    quantityDelta: dec(m.quantityDelta),
    quantityBefore: dec(m.quantityBefore),
    quantityAfter: dec(m.quantityAfter),
    reasonCode: m.reasonCode,
    notes: m.notes,
    warehouseId: m.warehouseId,
    warehouseName: m.warehouse.name,
    createdAt: m.createdAt.toISOString(),
    createdByName: m.createdBy.name ?? m.createdBy.email,
  }));

  return {
    ok: true,
    hub: {
      product: identity,
      activeStoreId: opts.storeId,
      canReadStock: true,
      canWriteCatalogue,
      inventory: {
        totalOnHand,
        totalReserved,
        totalAvailable,
        warehouses,
      },
      storeConfigs,
      pricing,
      purchasing,
      movements: {
        items: movements,
        total: movementTotal,
        page,
        pageSize,
      },
    },
  };
}
