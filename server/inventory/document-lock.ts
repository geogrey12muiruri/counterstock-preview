import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/*
 * Row-lock a document before reading its status in an inventory-changing
 * transition, so two concurrent transitions on the same document (e.g.
 * fulfil + cancel, double receive) serialize and the second sees the first's
 * status. Lock order: document → Sku → InventoryBalance.
 */

export async function lockSalesOrder(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${id} FOR UPDATE`;
}

export async function lockPurchaseOrder(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`;
}

export async function lockStockTransfer(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "StockTransfer" WHERE id = ${id} FOR UPDATE`;
}
