import type { Prisma } from "@prisma/client";
import { skuIdsReferencedByStockMovements } from "@/server/inventory/inventory-queries";
import { skuIdsReferencedByTransfers } from "@/server/inventory/transfer-queries";
import { skuIdsReferencedBySalesOrders } from "@/server/orders/order-queries";
import { skuIdsReferencedByPurchaseOrders } from "@/server/purchasing/purchase-order-queries";

/**
 * SKU ids whose code is locked: referenced by a stock movement or by a sales,
 * purchase or transfer line in any status (DRAFT and CANCELLED included).
 * Prices and store configurations do not lock a SKU.
 */
export async function findUsedSkuIds(
  db: Prisma.TransactionClient,
  skuIds: string[],
): Promise<Set<string>> {
  if (skuIds.length === 0) return new Set();
  const used = new Set<string>();
  // Sequential: `db` may be an interactive transaction client.
  for (const source of [
    skuIdsReferencedByStockMovements,
    skuIdsReferencedBySalesOrders,
    skuIdsReferencedByPurchaseOrders,
    skuIdsReferencedByTransfers,
  ]) {
    for (const id of await source(db, skuIds)) used.add(id);
  }
  return used;
}

export async function isSkuUsed(
  db: Prisma.TransactionClient,
  skuId: string,
): Promise<boolean> {
  return (await findUsedSkuIds(db, [skuId])).has(skuId);
}
