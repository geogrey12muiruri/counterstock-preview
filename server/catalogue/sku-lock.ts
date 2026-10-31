import { Prisma } from "@prisma/client";

/**
 * Row-lock SKUs with FOR UPDATE (ids sorted to avoid deadlocks).
 * FOR UPDATE conflicts with the FOR KEY SHARE lock Postgres takes on the Sku
 * row when any referencing row (movement, order/PO/transfer line) is inserted,
 * so a usage check made after this lock cannot miss a concurrent first use.
 * The UPDATE of Sku.code would also wait, but only after the usage check has
 * already passed — the lock must be taken before the check.
 */
export async function lockSkusForUpdate(
  tx: Prisma.TransactionClient,
  skuIds: string[],
): Promise<void> {
  if (skuIds.length === 0) return;
  const ids = [...new Set(skuIds)].sort();
  await tx.$queryRaw`
    SELECT id FROM "Sku" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE
  `;
}

/**
 * Row-lock SKUs with FOR SHARE (ids sorted). Commitment paths take this before
 * reading eligibility so the read cannot interleave with a lifecycle or type
 * change that holds lockSkusForUpdate on the same SKUs. Must be taken before
 * any InventoryBalance lock to keep a single lock order (Sku → balance).
 */
export async function lockSkusForShare(
  tx: Prisma.TransactionClient,
  skuIds: string[],
): Promise<void> {
  if (skuIds.length === 0) return;
  const ids = [...new Set(skuIds)].sort();
  await tx.$queryRaw`
    SELECT id FROM "Sku" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE
  `;
}
