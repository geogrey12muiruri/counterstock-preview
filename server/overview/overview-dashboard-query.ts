/**
 * Overview dashboard aggregation — presentation queries only.
 * Reuses existing domain statuses and canInStore gates; does not change stock math.
 */

import type { PolicyUser } from "@/lib/rbac";
import { organizationRoleCan } from "@/lib/tenancy/organization-permissions";
import { prisma } from "@/server/db/client";
import { listInventoryBalances } from "@/server/inventory/inventory-balance-queries";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

const ATTENTION_SAMPLE_LIMIT = 5;
const RECENT_POS_LIMIT = 6;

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

export type OverviewAttentionItem = {
  id: string;
  domain: "inventory" | "orders" | "purchasing" | "transfers";
  title: string;
  detail: string;
  status: string;
  href: string;
};

export type OverviewInventoryRow = {
  id: string | null;
  productName: string;
  skuCode: string;
  warehouseName: string;
  quantityOnHand: number;
  quantityAvailable: number;
  reorderPoint: number | null;
  stockStatus: "ok" | "low" | "zero";
  href: string;
};

export type OverviewDomainCounts = {
  zeroStock: number;
  lowStock: number;
  draftOrders: number;
  confirmedOrders: number;
  draftPurchaseOrders: number;
  openPurchaseOrders: number;
  draftTransfers: number;
  inTransitTransfers: number;
};

/** Store sales pulse for Overview — fulfilled sales (till + counter) + open work. */
export type OverviewSalesPulse = {
  todaySaleCount: number;
  todayRevenue: number;
  todayTillCount: number;
  todayCounterFulfilledCount: number;
  openCounterOrders: number;
  /** Sales value by payment method (fulfilled today). Null method → "UNSET". */
  paymentBreakdown: Array<{
    paymentMethod: string;
    count: number;
    total: number;
  }>;
  /** Top products sold today by quantity (fulfilled lines). */
  topProducts: Array<{
    skuId: string;
    skuCode: string;
    productName: string;
    unitLabel: string | null;
    quantity: number;
    lineValue: number;
  }>;
  recentSales: Array<{
    id: string;
    label: string;
    channel: "POS" | "COUNTER_ORDER";
    grandTotal: number;
    paymentMethod: string | null;
    customerName: string | null;
    fulfilledAt: string;
    href: string;
  }>;
};

/** Unused on Overview today — kept for OverviewActivitySection. */
export type OverviewActivityItem = {
  id: string;
  movementType: string;
  quantityDelta: number;
  skuCode: string;
  productName: string;
  warehouseName: string;
  createdAt: string;
  createdByName: string;
  href: string | null;
};

/** Unused on Overview today — kept for OverviewSnapshotSection. */
export type OverviewSnapshot = {
  enabledProducts: number;
  categories: number;
  warehouses: number;
  inventoryBalances: number;
  salesOrders: number;
  purchaseOrders: number;
  transfers: number;
  suppliers: number;
  customers: number;
  teamMembers: number;
};

export type OverviewDashboard = {
  store: { id: string; name: string; code: string | null };
  warehouses: Array<{ id: string; name: string; status: string }>;
  inventoryFilters: {
    warehouseId?: string;
    q?: string;
    includeZero: boolean;
    lowStock: boolean;
  };
  canReadStock: boolean;
  canReadOrders: boolean;
  canReadPurchasing: boolean;
  canCheckout: boolean;
  attentionItems: OverviewAttentionItem[];
  domainCounts: OverviewDomainCounts;
  salesPulse: OverviewSalesPulse | null;
  inventorySituation: OverviewInventoryRow[];
};

function startOfUtcDay(d = new Date()): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

function orderGrandTotal(
  lines: Array<{
    quantity: { toNumber?: () => number } | number;
    unitPrice: { toNumber?: () => number } | number;
  }>,
  discountAmount: { toNumber?: () => number } | number,
): number {
  const subtotal = lines.reduce(
    (sum, line) => sum + dec(line.quantity) * dec(line.unitPrice),
    0,
  );
  return Math.round((subtotal - dec(discountAmount)) * 10000) / 10000;
}

type BalanceRow = {
  id: string;
  warehouseId: string;
  warehouseName: string;
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  quantityOnHand: number;
  quantityAvailable: number;
  reorderPoint: number | null;
  stockStatus: "ok" | "low" | "zero";
};

type WarehouseOption = { id: string; name: string; status: string };

async function loadAttentionBalances(
  storeId: string,
  warehouses: Array<{ id: string; name: string }>,
): Promise<BalanceRow[]> {
  if (warehouses.length === 0) return [];

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { organizationId: true },
  });
  if (!store) return [];

  const warehouseIds = warehouses.map((w) => w.id);
  const warehouseNameById = new Map(warehouses.map((w) => [w.id, w.name]));

  const configs = await prisma.productStoreConfiguration.findMany({
    where: {
      storeId,
      enabled: true,
      product: {
        organizationId: store.organizationId,
        type: "stocked",
      },
    },
    select: {
      reorderPoint: true,
      product: {
        select: {
          id: true,
          name: true,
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
      skuCode: string;
      reorderPoint: number | null;
    }
  >();
  for (const cfg of configs) {
    const sku = cfg.product.sku;
    if (!sku) continue;
    skuMeta.set(sku.id, {
      productId: cfg.product.id,
      productName: cfg.product.name,
      skuCode: sku.code,
      reorderPoint: cfg.reorderPoint != null ? dec(cfg.reorderPoint) : null,
    });
  }
  if (skuMeta.size === 0) return [];

  const balances = await prisma.inventoryBalance.findMany({
    where: {
      warehouseId: { in: warehouseIds },
      skuId: { in: [...skuMeta.keys()] },
    },
    select: {
      id: true,
      warehouseId: true,
      skuId: true,
      quantityOnHand: true,
      quantityReserved: true,
    },
  });

  const rows: BalanceRow[] = [];
  for (const bal of balances) {
    const meta = skuMeta.get(bal.skuId);
    if (!meta) continue;
    const onHand = dec(bal.quantityOnHand);
    const reserved = dec(bal.quantityReserved);
    const status = stockStatus(onHand, meta.reorderPoint);
    if (status === "ok") continue;
    rows.push({
      id: bal.id,
      warehouseId: bal.warehouseId,
      warehouseName: warehouseNameById.get(bal.warehouseId) ?? bal.warehouseId,
      skuId: bal.skuId,
      skuCode: meta.skuCode,
      productId: meta.productId,
      productName: meta.productName,
      quantityOnHand: onHand,
      quantityAvailable: onHand - reserved,
      reorderPoint: meta.reorderPoint,
      stockStatus: status,
    });
  }

  rows.sort((a, b) => {
    const rank = (s: BalanceRow["stockStatus"]) => (s === "zero" ? 0 : 1);
    const byStatus = rank(a.stockStatus) - rank(b.stockStatus);
    if (byStatus !== 0) return byStatus;
    return a.productName.localeCompare(b.productName);
  });

  return rows;
}

function inventoryHref(row: BalanceRow): string {
  return row.id ? `/workspace/inventory/${row.id}` : "/workspace/inventory";
}

type FulfilledSaleRow = {
  id: string;
  channel: "POS" | "COUNTER_ORDER";
  receiptNumber: string | null;
  paymentMethod: string | null;
  discountAmount: { toNumber?: () => number } | number;
  fulfilledAt: Date | null;
  createdAt: Date;
  customer: { name: string } | null;
  lines: Array<{
    quantity: { toNumber?: () => number } | number;
    unitPrice: { toNumber?: () => number } | number;
  }>;
};

function mapFulfilledSale(
  o: FulfilledSaleRow,
): OverviewSalesPulse["recentSales"][number] {
  const label =
    o.channel === "POS"
      ? (o.receiptNumber ?? `Till · ${o.id.slice(0, 8)}`)
      : o.customer?.name
        ? `Order · ${o.customer.name}`
        : `Order · ${o.id.slice(0, 8)}`;
  return {
    id: o.id,
    label,
    channel: o.channel,
    grandTotal: orderGrandTotal(o.lines, o.discountAmount),
    paymentMethod: o.paymentMethod,
    customerName: o.customer?.name ?? null,
    fulfilledAt: (o.fulfilledAt ?? o.createdAt).toISOString(),
    href: `/workspace/orders/${o.id}`,
  };
}

/**
 * Build the Overview decision surface for one active store.
 */
export async function getOverviewDashboard(
  actor: PolicyUser,
  store: { id: string; name: string; code: string | null },
  inventoryFilters: {
    warehouseId?: string;
    q?: string;
    includeZero?: boolean;
    lowStock?: boolean;
  } = {},
): Promise<OverviewDashboard> {
  const storeAccess = await resolveStoreAccess(actor, store.id);
  const role = storeAccess?.organizationRole;
  const canReadStock = role ? organizationRoleCan(role, "stock.read") : false;
  const canReadOrders = role ? organizationRoleCan(role, "orders.read") : false;
  const canReadPurchasing = role
    ? organizationRoleCan(role, "purchasing.read")
    : false;
  const canCheckout = role ? organizationRoleCan(role, "pos.checkout") : false;

  const attentionItems: OverviewAttentionItem[] = [];
  const domainCounts: OverviewDomainCounts = {
    zeroStock: 0,
    lowStock: 0,
    draftOrders: 0,
    confirmedOrders: 0,
    draftPurchaseOrders: 0,
    openPurchaseOrders: 0,
    draftTransfers: 0,
    inTransitTransfers: 0,
  };

  let salesPulse: OverviewSalesPulse | null = null;
  let inventorySituation: OverviewInventoryRow[] = [];
  let warehouseOptions: WarehouseOption[] = [];

  if (canReadStock) {
    warehouseOptions = await prisma.warehouse.findMany({
      where: { storeId: store.id },
      select: { id: true, name: true, status: true },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });

    const [attentionBalances, inventoryResult, transferBundle] =
      await Promise.all([
        loadAttentionBalances(store.id, warehouseOptions),
        listInventoryBalances(actor, store.id, {
          page: 1,
          pageSize: 10,
          ...(inventoryFilters.warehouseId
            ? { warehouseId: inventoryFilters.warehouseId }
            : {}),
          ...(inventoryFilters.q ? { q: inventoryFilters.q } : {}),
          includeZero: inventoryFilters.includeZero ?? true,
          lowStock: inventoryFilters.lowStock ?? false,
        }),
        Promise.all([
          prisma.stockTransfer.count({
            where: {
              status: "DRAFT",
              fromWarehouse: { storeId: store.id },
              toWarehouse: { storeId: store.id },
            },
          }),
          prisma.stockTransfer.count({
            where: {
              status: "IN_TRANSIT",
              fromWarehouse: { storeId: store.id },
              toWarehouse: { storeId: store.id },
            },
          }),
          prisma.stockTransfer.findMany({
            where: {
              status: { in: ["IN_TRANSIT", "DRAFT"] },
              fromWarehouse: { storeId: store.id },
              toWarehouse: { storeId: store.id },
            },
            include: {
              fromWarehouse: { select: { name: true } },
              toWarehouse: { select: { name: true } },
            },
            orderBy: [{ status: "desc" }, { updatedAt: "desc" }],
            take: ATTENTION_SAMPLE_LIMIT,
          }),
        ]),
      ]);

    domainCounts.zeroStock = attentionBalances.filter(
      (r) => r.stockStatus === "zero",
    ).length;
    domainCounts.lowStock = attentionBalances.filter(
      (r) => r.stockStatus === "low",
    ).length;

    if (inventoryResult.ok) {
      inventorySituation = inventoryResult.items.map((row) => ({
        id: row.id,
        productName: row.productName,
        skuCode: row.skuCode,
        warehouseName: row.warehouseName,
        quantityOnHand: row.quantityOnHand,
        quantityAvailable: row.quantityAvailable,
        reorderPoint: row.reorderPoint,
        stockStatus: row.stockStatus,
        href: row.id ? `/workspace/inventory/${row.id}` : "/workspace/inventory",
      }));
    }

    for (const row of attentionBalances.slice(0, ATTENTION_SAMPLE_LIMIT)) {
      attentionItems.push({
        id: `inv-${row.id}`,
        domain: "inventory",
        title: row.productName,
        detail: `${row.skuCode} · ${row.warehouseName} · on hand ${row.quantityOnHand}`,
        status: row.stockStatus,
        href: inventoryHref(row),
      });
    }

    const [draftTransfers, inTransitTransfers, inTransitRows] = transferBundle;
    domainCounts.draftTransfers = draftTransfers;
    domainCounts.inTransitTransfers = inTransitTransfers;

    for (const t of inTransitRows) {
      attentionItems.push({
        id: `tr-${t.id}`,
        domain: "transfers",
        title: `Transfer ${t.fromWarehouse.name} → ${t.toWarehouse.name}`,
        detail:
          t.status === "IN_TRANSIT" ? "Awaiting receive" : "Draft — not shipped",
        status: t.status,
        href: `/workspace/transfers/${t.id}`,
      });
    }
  }

  if (canReadOrders) {
    const todayStart = startOfUtcDay();
    const saleSelect = {
      id: true,
      channel: true,
      receiptNumber: true,
      paymentMethod: true,
      discountAmount: true,
      fulfilledAt: true,
      createdAt: true,
      customer: { select: { name: true } },
      lines: {
        select: {
          skuId: true,
          quantity: true,
          unitPrice: true,
          sku: {
            select: {
              code: true,
              product: { select: { name: true, unitLabel: true } },
            },
          },
        },
      },
    } as const;

    const [draftOrders, confirmedOrders, orderRows, todaySales] =
      await Promise.all([
        prisma.salesOrder.count({
          where: { storeId: store.id, status: "DRAFT" },
        }),
        prisma.salesOrder.count({
          where: { storeId: store.id, status: "CONFIRMED" },
        }),
        prisma.salesOrder.findMany({
          where: {
            storeId: store.id,
            status: { in: ["DRAFT", "CONFIRMED"] },
            channel: "COUNTER_ORDER",
          },
          include: {
            warehouse: { select: { name: true } },
            customer: { select: { name: true } },
          },
          orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
          take: ATTENTION_SAMPLE_LIMIT,
        }),
        prisma.salesOrder.findMany({
          where: {
            storeId: store.id,
            status: "FULFILLED",
            fulfilledAt: { gte: todayStart },
          },
          select: saleSelect,
          orderBy: { fulfilledAt: "desc" },
        }),
      ]);

    domainCounts.draftOrders = draftOrders;
    domainCounts.confirmedOrders = confirmedOrders;

    let recentSource: FulfilledSaleRow[] = todaySales;
    if (todaySales.length < RECENT_POS_LIMIT) {
      const older = await prisma.salesOrder.findMany({
        where: {
          storeId: store.id,
          status: "FULFILLED",
          OR: [
            { fulfilledAt: { lt: todayStart } },
            { fulfilledAt: null, createdAt: { lt: todayStart } },
          ],
        },
        select: saleSelect,
        orderBy: { fulfilledAt: "desc" },
        take: RECENT_POS_LIMIT - todaySales.length,
      });
      recentSource = [...todaySales, ...older];
    } else {
      recentSource = todaySales.slice(0, RECENT_POS_LIMIT);
    }

    const todayRevenue = todaySales.reduce(
      (sum, o) => sum + orderGrandTotal(o.lines, o.discountAmount),
      0,
    );
    const todayTillCount = todaySales.filter((o) => o.channel === "POS").length;
    const todayCounterFulfilledCount = todaySales.filter(
      (o) => o.channel === "COUNTER_ORDER",
    ).length;

    const payMap = new Map<string, { count: number; total: number }>();
    for (const o of todaySales) {
      const key = o.paymentMethod ?? "UNSET";
      const prev = payMap.get(key) ?? { count: 0, total: 0 };
      prev.count += 1;
      prev.total += orderGrandTotal(o.lines, o.discountAmount);
      payMap.set(key, prev);
    }
    const paymentBreakdown = [...payMap.entries()]
      .map(([paymentMethod, v]) => ({
        paymentMethod,
        count: v.count,
        total: Math.round(v.total * 10000) / 10000,
      }))
      .sort((a, b) => b.total - a.total);

    const productMap = new Map<
      string,
      {
        skuId: string;
        skuCode: string;
        productName: string;
        unitLabel: string | null;
        quantity: number;
        lineValue: number;
      }
    >();
    for (const o of todaySales) {
      for (const line of o.lines) {
        const qty = Number(line.quantity);
        const price = Number(line.unitPrice);
        const prev = productMap.get(line.skuId) ?? {
          skuId: line.skuId,
          skuCode: line.sku.code,
          productName: line.sku.product.name,
          unitLabel: line.sku.product.unitLabel ?? null,
          quantity: 0,
          lineValue: 0,
        };
        prev.quantity += qty;
        prev.lineValue += qty * price;
        productMap.set(line.skuId, prev);
      }
    }
    const topProducts = [...productMap.values()]
      .map((p) => ({
        ...p,
        quantity: Math.round(p.quantity * 10000) / 10000,
        lineValue: Math.round(p.lineValue * 10000) / 10000,
      }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 8);

    salesPulse = {
      todaySaleCount: todaySales.length,
      todayRevenue: Math.round(todayRevenue * 10000) / 10000,
      todayTillCount,
      todayCounterFulfilledCount,
      openCounterOrders: draftOrders + confirmedOrders,
      paymentBreakdown,
      topProducts,
      recentSales: recentSource.map(mapFulfilledSale),
    };

    for (const o of orderRows) {
      attentionItems.push({
        id: `so-${o.id}`,
        domain: "orders",
        title: o.customer?.name ? `Order · ${o.customer.name}` : "Walk-in order",
        detail:
          o.status === "CONFIRMED"
            ? `${o.warehouse.name} · reserved — fulfill next`
            : `${o.warehouse.name} · draft — confirm to reserve`,
        status: o.status,
        href: `/workspace/orders/${o.id}`,
      });
    }
  }

  if (canReadPurchasing) {
    const [draftPurchaseOrders, openPurchaseOrders, poRows] = await Promise.all([
      prisma.purchaseOrder.count({
        where: { storeId: store.id, status: "DRAFT" },
      }),
      prisma.purchaseOrder.count({
        where: {
          storeId: store.id,
          status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] },
        },
      }),
      prisma.purchaseOrder.findMany({
        where: {
          storeId: store.id,
          status: { in: ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] },
        },
        include: {
          supplier: { select: { name: true } },
          warehouse: { select: { name: true } },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: ATTENTION_SAMPLE_LIMIT,
      }),
    ]);

    domainCounts.draftPurchaseOrders = draftPurchaseOrders;
    domainCounts.openPurchaseOrders = openPurchaseOrders;

    for (const po of poRows) {
      const detail =
        po.status === "DRAFT"
          ? `${po.supplier.name} · draft — place order`
          : po.status === "PARTIALLY_RECEIVED"
            ? `${po.supplier.name} · ${po.warehouse.name} · partial — receive remaining`
            : `${po.supplier.name} · ${po.warehouse.name} · ordered — receive`;
      attentionItems.push({
        id: `po-${po.id}`,
        domain: "purchasing",
        title: `PO · ${po.supplier.name}`,
        detail,
        status: po.status,
        href: `/workspace/purchasing/${po.id}`,
      });
    }
  }

  const domainRank: Record<OverviewAttentionItem["domain"], number> = {
    inventory: 0,
    transfers: 1,
    orders: 2,
    purchasing: 3,
  };
  const statusRank = (status: string) => {
    const k = status.toUpperCase();
    if (k === "ZERO") return 0;
    if (k === "LOW") return 1;
    if (k === "IN_TRANSIT") return 2;
    if (k === "PARTIALLY_RECEIVED") return 3;
    if (k === "CONFIRMED" || k === "ORDERED") return 4;
    if (k === "DRAFT") return 5;
    return 6;
  };
  attentionItems.sort((a, b) => {
    const byDomain = domainRank[a.domain] - domainRank[b.domain];
    if (byDomain !== 0) return byDomain;
    return statusRank(a.status) - statusRank(b.status);
  });

  return {
    store: { id: store.id, name: store.name, code: store.code },
    warehouses: warehouseOptions,
    inventoryFilters: {
      ...(inventoryFilters.warehouseId
        ? { warehouseId: inventoryFilters.warehouseId }
        : {}),
      ...(inventoryFilters.q ? { q: inventoryFilters.q } : {}),
      includeZero: inventoryFilters.includeZero ?? true,
      lowStock: inventoryFilters.lowStock ?? false,
    },
    canReadStock,
    canReadOrders,
    canReadPurchasing,
    canCheckout,
    attentionItems: attentionItems.slice(0, 12),
    domainCounts,
    salesPulse,
    inventorySituation,
  };
}

/** Pure helper for unit tests — attention total from domain counts. */
export function countAttentionSignals(counts: OverviewDomainCounts): number {
  return (
    counts.zeroStock +
    counts.lowStock +
    counts.draftOrders +
    counts.confirmedOrders +
    counts.draftPurchaseOrders +
    counts.openPurchaseOrders +
    counts.draftTransfers +
    counts.inTransitTransfers
  );
}
