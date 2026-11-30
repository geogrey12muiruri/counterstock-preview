import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";

/**
 * G24 — open commitments that must be cleared before soft-deactivating a warehouse.
 * Mirrors the catalogue open-work pattern (`product-open-work.ts`) but scoped to
 * one warehouse rather than SKU set.
 */

export type WarehouseOpenWork = {
  reservedBalanceRows: number;
  reservedQuantityTotal: number;
  salesOrders: { draft: number; confirmed: number };
  purchaseOrders: { ordered: number; partiallyReceived: number };
  transfers: { draft: number; inTransit: number };
};

export type WarehouseDeactivationBlocker =
  | "RESERVED_STOCK"
  | "DRAFT_SALES_ORDERS"
  | "CONFIRMED_SALES_ORDERS"
  | "ORDERED_PURCHASE_ORDERS"
  | "PARTIALLY_RECEIVED_PURCHASE_ORDERS"
  | "DRAFT_TRANSFERS"
  | "IN_TRANSIT_TRANSFERS";

const BLOCKER_LABEL: Record<
  WarehouseDeactivationBlocker,
  (w: WarehouseOpenWork) => string
> = {
  RESERVED_STOCK: (w) =>
    `${formatQty(w.reservedQuantityTotal)} reserved across ${w.reservedBalanceRows} balance row(s)`,
  DRAFT_SALES_ORDERS: (w) => `${w.salesOrders.draft} draft sales order(s)`,
  CONFIRMED_SALES_ORDERS: (w) =>
    `${w.salesOrders.confirmed} confirmed sales order(s)`,
  ORDERED_PURCHASE_ORDERS: (w) =>
    `${w.purchaseOrders.ordered} ordered purchase order(s)`,
  PARTIALLY_RECEIVED_PURCHASE_ORDERS: (w) =>
    `${w.purchaseOrders.partiallyReceived} partially received purchase order(s)`,
  DRAFT_TRANSFERS: (w) => `${w.transfers.draft} draft transfer(s)`,
  IN_TRANSIT_TRANSFERS: (w) => `${w.transfers.inTransit} in-transit transfer(s)`,
};

/** D-G24 Option A minimum set + recommended draft sales block. */
const DEACTIVATION_BLOCKERS: Array<
  [WarehouseDeactivationBlocker, (w: WarehouseOpenWork) => number]
> = [
  ["RESERVED_STOCK", (w) => w.reservedBalanceRows],
  ["DRAFT_SALES_ORDERS", (w) => w.salesOrders.draft],
  ["CONFIRMED_SALES_ORDERS", (w) => w.salesOrders.confirmed],
  ["ORDERED_PURCHASE_ORDERS", (w) => w.purchaseOrders.ordered],
  [
    "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
    (w) => w.purchaseOrders.partiallyReceived,
  ],
  ["DRAFT_TRANSFERS", (w) => w.transfers.draft],
  ["IN_TRANSIT_TRANSFERS", (w) => w.transfers.inTransit],
];

function formatQty(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(4).replace(/\.?0+$/, "");
}

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function loadWarehouseOpenWork(
  warehouseId: string,
  db: DbClient = prisma,
): Promise<WarehouseOpenWork> {
  const [
    reservedAgg,
    draftSales,
    confirmedSales,
    orderedPos,
    partialPos,
    draftTransfers,
    inTransitTransfers,
  ] = await Promise.all([
    db.inventoryBalance.aggregate({
      where: {
        warehouseId,
        quantityReserved: { gt: 0 },
      },
      _count: { _all: true },
      _sum: { quantityReserved: true },
    }),
    db.salesOrder.count({
      where: { warehouseId, status: "DRAFT" },
    }),
    db.salesOrder.count({
      where: { warehouseId, status: "CONFIRMED" },
    }),
    db.purchaseOrder.count({
      where: { warehouseId, status: "ORDERED" },
    }),
    db.purchaseOrder.count({
      where: { warehouseId, status: "PARTIALLY_RECEIVED" },
    }),
    db.stockTransfer.count({
      where: {
        status: "DRAFT",
        OR: [{ fromWarehouseId: warehouseId }, { toWarehouseId: warehouseId }],
      },
    }),
    db.stockTransfer.count({
      where: {
        status: "IN_TRANSIT",
        OR: [{ fromWarehouseId: warehouseId }, { toWarehouseId: warehouseId }],
      },
    }),
  ]);

  return {
    reservedBalanceRows: reservedAgg._count._all,
    reservedQuantityTotal: Number(reservedAgg._sum.quantityReserved ?? 0),
    salesOrders: { draft: draftSales, confirmed: confirmedSales },
    purchaseOrders: {
      ordered: orderedPos,
      partiallyReceived: partialPos,
    },
    transfers: { draft: draftTransfers, inTransit: inTransitTransfers },
  };
}

export function warehouseDeactivationBlockers(
  work: WarehouseOpenWork,
): WarehouseDeactivationBlocker[] {
  return DEACTIVATION_BLOCKERS.filter(([, count]) => count(work) !== 0).map(
    ([key]) => key,
  );
}

export function describeWarehouseDeactivationBlockers(
  work: WarehouseOpenWork,
  blockers: WarehouseDeactivationBlocker[],
): string {
  return blockers.map((b) => BLOCKER_LABEL[b](work)).join("; ");
}

export type WarehouseDeactivationAssessment = {
  work: WarehouseOpenWork;
  blockers: WarehouseDeactivationBlocker[];
  blocked: boolean;
  message: string | null;
};

export async function assessWarehouseDeactivation(
  warehouseId: string,
  db: DbClient = prisma,
): Promise<WarehouseDeactivationAssessment> {
  const work = await loadWarehouseOpenWork(warehouseId, db);
  const blockers = warehouseDeactivationBlockers(work);
  if (blockers.length === 0) {
    return { work, blockers, blocked: false, message: null };
  }
  return {
    work,
    blockers,
    blocked: true,
    message: `Cannot deactivate warehouse while open commitments remain: ${describeWarehouseDeactivationBlockers(work, blockers)}. Resolve them, then try again.`,
  };
}
