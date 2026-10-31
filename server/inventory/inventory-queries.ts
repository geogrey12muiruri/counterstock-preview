import type { Prisma } from "@prisma/client";

/** Σ on-hand and Σ reserved for the SKUs across every warehouse of the organization. */
export async function getSkuStockTotals(
  db: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<{ onHand: number; reserved: number }> {
  if (skuIds.length === 0) return { onHand: 0, reserved: 0 };
  const agg = await db.inventoryBalance.aggregate({
    where: { skuId: { in: skuIds }, warehouse: { store: { organizationId } } },
    _sum: { quantityOnHand: true, quantityReserved: true },
  });
  return {
    onHand: Number(agg._sum.quantityOnHand ?? 0),
    reserved: Number(agg._sum.quantityReserved ?? 0),
  };
}

/** SKU ids that have at least one stock movement in any warehouse. */
export async function skuIdsReferencedByStockMovements(
  db: Prisma.TransactionClient,
  skuIds: string[],
): Promise<Set<string>> {
  if (skuIds.length === 0) return new Set();
  const rows = await db.stockMovement.findMany({
    where: { skuId: { in: skuIds } },
    select: { skuId: true },
    distinct: ["skuId"],
  });
  return new Set(rows.map((r) => r.skuId));
}
