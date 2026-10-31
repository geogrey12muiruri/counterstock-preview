import { Prisma, type StockMovementType } from "@prisma/client";
import { fail } from "@/server/inventory/inventory-errors";

type Tx = Prisma.TransactionClient;

/*
 * Inventory balance invariant: 0 ≤ quantityReserved ≤ quantityOnHand.
 * Enforced here (every write happens under the balance row lock and is
 * validated against the locked values) and by DB CHECKs (M10). CHECKs are
 * per-statement and not deferrable, so each single UPDATE must itself keep
 * the invariant — never decrement on-hand and release reserved separately.
 *
 * Lock order: Sku rows (lockSkusForShare/ForUpdate, sorted) → InventoryBalance
 * rows, one per (warehouse, sku), taken in sorted skuId order by multi-line
 * callers (see sortLinesForLocking).
 */

function asNumber(value: Prisma.Decimal | number | string): number {
  if (typeof value === "number") return value;
  return new Prisma.Decimal(value).toNumber();
}

function createBalanceId(): string {
  const rand = Math.random().toString(36).slice(2, 12);
  const time = Date.now().toString(36);
  return `c${time}${rand}`.slice(0, 25);
}

export type LockedBalance = {
  id: string;
  organizationId: string;
  quantityOnHand: number;
  quantityReserved: number;
  available: number;
};

/** Order lines by skuId so multi-line commands take balance locks in one global order. */
export function sortLinesForLocking<T extends { skuId: string }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => (a.skuId < b.skuId ? -1 : a.skuId > b.skuId ? 1 : 0));
}

/**
 * Lock the balance row (FOR UPDATE) and return on-hand / reserved / available.
 * `ensureRow` creates a 0/0 row first (inbound and reservation paths); release
 * and consume require an existing row.
 */
export async function lockInventoryBalance(
  tx: Tx,
  warehouseId: string,
  skuId: string,
  { ensureRow = true }: { ensureRow?: boolean } = {},
): Promise<LockedBalance> {
  if (ensureRow) {
    await tx.$executeRaw`
      INSERT INTO "InventoryBalance" (
        id, "organizationId", "warehouseId", "skuId", "quantityOnHand", "quantityReserved", "createdAt", "updatedAt"
      )
      VALUES (
        ${createBalanceId()},
        (SELECT s."organizationId" FROM "Warehouse" w JOIN "Store" s ON s.id = w."storeId" WHERE w.id = ${warehouseId}),
        ${warehouseId},
        ${skuId},
        0,
        0,
        NOW(),
        NOW()
      )
      ON CONFLICT ("warehouseId", "skuId") DO NOTHING
    `;
  }

  const locked = await tx.$queryRaw<
    Array<{
      id: string;
      organizationId: string;
      quantityOnHand: Prisma.Decimal;
      quantityReserved: Prisma.Decimal;
    }>
  >`
    SELECT b.id, s."organizationId", b."quantityOnHand", b."quantityReserved"
    FROM "InventoryBalance" b
    JOIN "Warehouse" w ON w.id = b."warehouseId"
    JOIN "Store" s ON s.id = w."storeId"
    WHERE b."warehouseId" = ${warehouseId} AND b."skuId" = ${skuId}
    FOR UPDATE OF b
  `;

  const row = locked[0];
  if (!row) {
    fail("BALANCE_NOT_FOUND", "No inventory balance for this warehouse and SKU.");
  }

  const quantityOnHand = asNumber(row.quantityOnHand);
  const quantityReserved = asNumber(row.quantityReserved);
  return {
    id: row.id,
    organizationId: row.organizationId,
    quantityOnHand,
    quantityReserved,
    available: quantityOnHand - quantityReserved,
  };
}

/** available = onHand − reserved, read under the balance row lock. */
export async function availableQty(
  tx: Tx,
  warehouseId: string,
  skuId: string,
): Promise<number> {
  const bal = await lockInventoryBalance(tx, warehouseId, skuId);
  return bal.available;
}

function assertPositiveQuantity(qty: number, label: string) {
  // Phase 2: Decimal(18,4) inventory — discrete vs measured is enforced at sale/receive boundaries.
  const rounded = Math.round(qty * 10_000) / 10_000;
  if (!Number.isFinite(qty) || qty <= 0 || rounded !== qty) {
    fail(
      "INVALID_QUANTITY",
      `${label} quantity must be greater than zero with at most 4 decimal places.`,
    );
  }
}

/**
 * Reserve qty from available stock (no movement). Fails if available < qty,
 * so reserved never exceeds on-hand.
 */
export async function reserveQuantity(
  tx: Tx,
  warehouseId: string,
  skuId: string,
  qty: number,
): Promise<LockedBalance> {
  assertPositiveQuantity(qty, "Reserve");

  const bal = await lockInventoryBalance(tx, warehouseId, skuId);
  if (bal.available < qty) {
    fail(
      "INSUFFICIENT_STOCK",
      `Insufficient available stock to reserve (need ${qty}, available ${bal.available}).`,
    );
  }

  const nextReserved = bal.quantityReserved + qty;
  await tx.inventoryBalance.update({
    where: { id: bal.id },
    data: { quantityReserved: new Prisma.Decimal(nextReserved) },
  });

  return {
    ...bal,
    quantityReserved: nextReserved,
    available: bal.quantityOnHand - nextReserved,
  };
}

/**
 * Release a reservation without touching on-hand (order cancel). Fails if
 * qty exceeds the reserved quantity, so reserved never goes negative.
 */
export async function releaseReservedQuantity(
  tx: Tx,
  warehouseId: string,
  skuId: string,
  qty: number,
): Promise<LockedBalance> {
  assertPositiveQuantity(qty, "Release");

  const bal = await lockInventoryBalance(tx, warehouseId, skuId, { ensureRow: false });
  if (bal.quantityReserved < qty) {
    fail(
      "INSUFFICIENT_RESERVED",
      `Cannot release ${qty}: only ${bal.quantityReserved} reserved.`,
    );
  }

  const nextReserved = bal.quantityReserved - qty;
  await tx.inventoryBalance.update({
    where: { id: bal.id },
    data: { quantityReserved: new Prisma.Decimal(nextReserved) },
  });

  return {
    ...bal,
    quantityReserved: nextReserved,
    available: bal.quantityOnHand - nextReserved,
  };
}

export type ConsumeReservedInput = {
  warehouseId: string;
  skuId: string;
  quantity: number;
  movementType: StockMovementType;
  notes?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  createdById: string;
};

export type ConsumeReservedResult = {
  balanceId: string;
  quantityBefore: number;
  quantityAfter: number;
  quantityDelta: number;
  reservedBefore: number;
  reservedAfter: number;
  movementId: string;
};

/**
 * Canonical "consume reserved stock" (fulfilment): under the balance row lock,
 * require reserved ≥ qty and on-hand ≥ qty, then decrement BOTH columns in a
 * single guarded UPDATE and write the movement in the same transaction.
 */
export async function consumeReservedStock(
  tx: Tx,
  input: ConsumeReservedInput,
): Promise<ConsumeReservedResult> {
  assertPositiveQuantity(input.quantity, "Consume");
  const qty = input.quantity;

  const bal = await lockInventoryBalance(tx, input.warehouseId, input.skuId, {
    ensureRow: false,
  });
  if (bal.quantityReserved < qty) {
    fail(
      "INSUFFICIENT_RESERVED",
      `Cannot consume ${qty}: only ${bal.quantityReserved} reserved.`,
    );
  }
  if (bal.quantityOnHand < qty) {
    fail(
      "INSUFFICIENT_STOCK",
      `Insufficient stock: on hand ${bal.quantityOnHand}, need ${qty}.`,
    );
  }

  const qtyDec = new Prisma.Decimal(qty);
  const updated = await tx.$executeRaw`
    UPDATE "InventoryBalance"
    SET "quantityOnHand" = "quantityOnHand" - ${qtyDec},
        "quantityReserved" = "quantityReserved" - ${qtyDec},
        "updatedAt" = NOW()
    WHERE id = ${bal.id}
      AND "quantityReserved" >= ${qtyDec}
      AND "quantityOnHand" >= ${qtyDec}
  `;
  if (updated !== 1) {
    fail("INSUFFICIENT_RESERVED", "Reservation changed while consuming stock.");
  }

  const after = bal.quantityOnHand - qty;
  const movement = await tx.stockMovement.create({
    data: {
      organizationId: bal.organizationId,
      warehouseId: input.warehouseId,
      skuId: input.skuId,
      movementType: input.movementType,
      quantityDelta: new Prisma.Decimal(-qty),
      quantityBefore: new Prisma.Decimal(bal.quantityOnHand),
      quantityAfter: new Prisma.Decimal(after),
      notes: input.notes ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      createdById: input.createdById,
    },
    select: { id: true },
  });

  return {
    balanceId: bal.id,
    quantityBefore: bal.quantityOnHand,
    quantityAfter: after,
    quantityDelta: -qty,
    reservedBefore: bal.quantityReserved,
    reservedAfter: bal.quantityReserved - qty,
    movementId: movement.id,
  };
}
