import type { Prisma, ProductType } from "@prisma/client";
import { getSkuStockTotals } from "@/server/inventory/inventory-queries";
import { countOpenTransfersForSkus } from "@/server/inventory/transfer-queries";
import { countOpenSalesOrdersForSkus } from "@/server/orders/order-queries";
import { countOpenPurchaseOrdersForSkus } from "@/server/purchasing/purchase-order-queries";

/**
 * Stock and open documents for a product's SKUs, answered by the owning
 * domains. Callers must hold lockSkusForUpdate on the SKUs: every stock write
 * and document line insert for them then waits, so the answer cannot change
 * before the caller commits.
 */
export type SkuOpenWork = {
  onHand: number;
  reserved: number;
  salesOrders: { draft: number; confirmed: number };
  purchaseOrders: { draft: number; ordered: number; partiallyReceived: number };
  transfers: { draft: number; inTransit: number };
};

export async function loadSkuOpenWork(
  tx: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<SkuOpenWork> {
  // Sequential: `tx` is an interactive transaction client.
  const stock = await getSkuStockTotals(tx, organizationId, skuIds);
  const salesOrders = await countOpenSalesOrdersForSkus(tx, organizationId, skuIds);
  const purchaseOrders = await countOpenPurchaseOrdersForSkus(tx, organizationId, skuIds);
  const transfers = await countOpenTransfersForSkus(tx, organizationId, skuIds);
  return { ...stock, salesOrders, purchaseOrders, transfers };
}

export type OpenWorkBlocker =
  | "ON_HAND_STOCK"
  | "RESERVED_STOCK"
  | "DRAFT_SALES_ORDERS"
  | "CONFIRMED_SALES_ORDERS"
  | "DRAFT_PURCHASE_ORDERS"
  | "ORDERED_PURCHASE_ORDERS"
  | "PARTIALLY_RECEIVED_PURCHASE_ORDERS"
  | "DRAFT_TRANSFERS"
  | "IN_TRANSIT_TRANSFERS";

const BLOCKER_LABEL: Record<OpenWorkBlocker, (w: SkuOpenWork) => string> = {
  ON_HAND_STOCK: (w) => `${w.onHand} on hand`,
  RESERVED_STOCK: (w) => `${w.reserved} reserved`,
  DRAFT_SALES_ORDERS: (w) => `${w.salesOrders.draft} draft sales order(s)`,
  CONFIRMED_SALES_ORDERS: (w) => `${w.salesOrders.confirmed} confirmed sales order(s)`,
  DRAFT_PURCHASE_ORDERS: (w) => `${w.purchaseOrders.draft} draft purchase order(s)`,
  ORDERED_PURCHASE_ORDERS: (w) => `${w.purchaseOrders.ordered} ordered purchase order(s)`,
  PARTIALLY_RECEIVED_PURCHASE_ORDERS: (w) =>
    `${w.purchaseOrders.partiallyReceived} partially received purchase order(s)`,
  DRAFT_TRANSFERS: (w) => `${w.transfers.draft} draft transfer(s)`,
  IN_TRANSIT_TRANSFERS: (w) => `${w.transfers.inTransit} in-transit transfer(s)`,
};

const ALL_BLOCKERS: Array<[OpenWorkBlocker, (w: SkuOpenWork) => number]> = [
  ["ON_HAND_STOCK", (w) => w.onHand],
  ["RESERVED_STOCK", (w) => w.reserved],
  ["DRAFT_SALES_ORDERS", (w) => w.salesOrders.draft],
  ["CONFIRMED_SALES_ORDERS", (w) => w.salesOrders.confirmed],
  ["DRAFT_PURCHASE_ORDERS", (w) => w.purchaseOrders.draft],
  ["ORDERED_PURCHASE_ORDERS", (w) => w.purchaseOrders.ordered],
  ["PARTIALLY_RECEIVED_PURCHASE_ORDERS", (w) => w.purchaseOrders.partiallyReceived],
  ["DRAFT_TRANSFERS", (w) => w.transfers.draft],
  ["IN_TRANSIT_TRANSFERS", (w) => w.transfers.inTransit],
];

function present(work: SkuOpenWork, keys: readonly OpenWorkBlocker[]): OpenWorkBlocker[] {
  return ALL_BLOCKERS.filter(([key, count]) => keys.includes(key) && count(work) !== 0).map(
    ([key]) => key,
  );
}

/** Spec §7.4: archive needs zero stock and no open document of any kind, drafts included. */
export function archiveBlockers(work: SkuOpenWork): OpenWorkBlocker[] {
  return present(
    work,
    ALL_BLOCKERS.map(([key]) => key),
  );
}

/**
 * Plan §5.8 (D-3). Drafts do not block: they are re-evaluated under the new
 * type when committed.
 */
export function typeChangeBlockers(
  work: SkuOpenWork,
  from: ProductType,
  to: ProductType,
): OpenWorkBlocker[] {
  if (from === to) return [];
  if (from === "stocked") {
    return present(work, [
      "ON_HAND_STOCK",
      "RESERVED_STOCK",
      "CONFIRMED_SALES_ORDERS",
      "ORDERED_PURCHASE_ORDERS",
      "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
      "DRAFT_TRANSFERS",
      "IN_TRANSIT_TRANSFERS",
    ]);
  }
  return present(work, [
    "CONFIRMED_SALES_ORDERS",
    "ORDERED_PURCHASE_ORDERS",
    "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
  ]);
}

export function describeBlockers(work: SkuOpenWork, blockers: OpenWorkBlocker[]): string {
  return blockers.map((b) => BLOCKER_LABEL[b](work)).join(", ");
}
