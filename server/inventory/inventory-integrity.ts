import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";

/**
 * G26 — Read-only inventory integrity checks.
 * Detection only: never mutates balances, movements, or reservations.
 */

export type IntegrityFindingCode =
  | "ON_HAND_VS_MOVEMENTS"
  | "RESERVED_VS_CONFIRMED_ORDERS"
  | "DUPLICATE_OPENING_STOCK"
  | "MOVEMENT_CHAIN_BREAK"
  | "ORPHAN_MOVEMENTS_NO_BALANCE"
  | "RESERVED_ON_INACTIVE_WAREHOUSE";

export type IntegritySeverity = "error" | "warning";

export type IntegrityFinding = {
  code: IntegrityFindingCode;
  severity: IntegritySeverity;
  warehouseId: string;
  skuId: string | null;
  message: string;
  expected: number | null;
  actual: number | null;
};

export type IntegrityCheckReport = {
  storeId: string;
  warehouseId: string | null;
  checkedAt: string;
  balancesScanned: number;
  movementsScanned: number;
  findings: IntegrityFinding[];
  truncated: boolean;
  summary: Record<IntegrityFindingCode, number>;
};

export const INTEGRITY_FINDING_CODES: IntegrityFindingCode[] = [
  "ON_HAND_VS_MOVEMENTS",
  "RESERVED_VS_CONFIRMED_ORDERS",
  "DUPLICATE_OPENING_STOCK",
  "MOVEMENT_CHAIN_BREAK",
  "ORPHAN_MOVEMENTS_NO_BALANCE",
  "RESERVED_ON_INACTIVE_WAREHOUSE",
];

const DEFAULT_FINDING_LIMIT = 500;

type DbClient = Prisma.TransactionClient | typeof prisma;

function emptySummary(): Record<IntegrityFindingCode, number> {
  return {
    ON_HAND_VS_MOVEMENTS: 0,
    RESERVED_VS_CONFIRMED_ORDERS: 0,
    DUPLICATE_OPENING_STOCK: 0,
    MOVEMENT_CHAIN_BREAK: 0,
    ORPHAN_MOVEMENTS_NO_BALANCE: 0,
    RESERVED_ON_INACTIVE_WAREHOUSE: 0,
  };
}

export function compareDecimalLike(a: number, b: number, eps = 1e-9): boolean {
  return Math.abs(a - b) <= eps;
}

/** Pure helpers — unit-tested without Prisma. */
export function findingOnHandVsMovements(input: {
  warehouseId: string;
  skuId: string;
  onHand: number;
  ledgerSum: number;
}): IntegrityFinding | null {
  if (compareDecimalLike(input.onHand, input.ledgerSum)) return null;
  return {
    code: "ON_HAND_VS_MOVEMENTS",
    severity: "error",
    warehouseId: input.warehouseId,
    skuId: input.skuId,
    message: `On-hand ${input.onHand} does not match sum of movement deltas ${input.ledgerSum}.`,
    expected: input.ledgerSum,
    actual: input.onHand,
  };
}

export function findingReservedVsConfirmed(input: {
  warehouseId: string;
  skuId: string;
  reserved: number;
  confirmedQty: number;
}): IntegrityFinding | null {
  if (compareDecimalLike(input.reserved, input.confirmedQty)) return null;
  return {
    code: "RESERVED_VS_CONFIRMED_ORDERS",
    severity: "error",
    warehouseId: input.warehouseId,
    skuId: input.skuId,
    message: `Reserved ${input.reserved} does not match confirmed order lines ${input.confirmedQty}.`,
    expected: input.confirmedQty,
    actual: input.reserved,
  };
}

export function findingDuplicateOpening(input: {
  warehouseId: string;
  skuId: string;
  openingCount: number;
}): IntegrityFinding | null {
  if (input.openingCount <= 1) return null;
  return {
    code: "DUPLICATE_OPENING_STOCK",
    severity: "error",
    warehouseId: input.warehouseId,
    skuId: input.skuId,
    message: `${input.openingCount} OPENING_STOCK movements exist for this warehouse×SKU (expected at most 1).`,
    expected: 1,
    actual: input.openingCount,
  };
}

export function findingMovementChainBreak(input: {
  warehouseId: string;
  skuId: string;
  movementId: string;
  quantityBefore: number;
  quantityDelta: number;
  quantityAfter: number;
}): IntegrityFinding | null {
  const computed = input.quantityBefore + input.quantityDelta;
  if (compareDecimalLike(computed, input.quantityAfter)) return null;
  return {
    code: "MOVEMENT_CHAIN_BREAK",
    severity: "error",
    warehouseId: input.warehouseId,
    skuId: input.skuId,
    message: `Movement ${input.movementId}: quantityAfter ${input.quantityAfter} ≠ before ${input.quantityBefore} + delta ${input.quantityDelta}.`,
    expected: computed,
    actual: input.quantityAfter,
  };
}

function pushCapped(
  findings: IntegrityFinding[],
  next: IntegrityFinding | null,
  limit: number,
): boolean {
  if (!next) return false;
  if (findings.length >= limit) return true;
  findings.push(next);
  return findings.length >= limit;
}

export type RunIntegrityChecksInput = {
  storeId: string;
  warehouseId?: string;
  findingLimit?: number;
  /** Skip expensive per-movement chain walk (still runs aggregations). */
  skipMovementChain?: boolean;
};

/**
 * Scan store (optionally one warehouse) for integrity findings.
 * Read-only: SELECT / aggregate only.
 */
export async function runInventoryIntegrityChecks(
  input: RunIntegrityChecksInput,
  db: DbClient = prisma,
): Promise<IntegrityCheckReport> {
  const limit = input.findingLimit ?? DEFAULT_FINDING_LIMIT;
  const findings: IntegrityFinding[] = [];
  let truncated = false;

  const warehouses = await db.warehouse.findMany({
    where: {
      storeId: input.storeId,
      ...(input.warehouseId ? { id: input.warehouseId } : {}),
    },
    select: { id: true, status: true },
  });
  const warehouseIds = warehouses.map((w) => w.id);
  const warehouseStatus = new Map(warehouses.map((w) => [w.id, w.status]));

  if (warehouseIds.length === 0) {
    return {
      storeId: input.storeId,
      warehouseId: input.warehouseId ?? null,
      checkedAt: new Date().toISOString(),
      balancesScanned: 0,
      movementsScanned: 0,
      findings: [],
      truncated: false,
      summary: emptySummary(),
    };
  }

  const balances = await db.inventoryBalance.findMany({
    where: { warehouseId: { in: warehouseIds } },
    select: {
      warehouseId: true,
      skuId: true,
      quantityOnHand: true,
      quantityReserved: true,
    },
  });

  const movementSums = await db.stockMovement.groupBy({
    by: ["warehouseId", "skuId"],
    where: { warehouseId: { in: warehouseIds } },
    _sum: { quantityDelta: true },
    _count: { _all: true },
  });
  const ledgerByKey = new Map(
    movementSums.map((row) => [
      `${row.warehouseId}::${row.skuId}`,
      {
        sum: Number(row._sum.quantityDelta ?? 0),
        count: row._count._all,
      },
    ]),
  );

  const openingCounts = await db.stockMovement.groupBy({
    by: ["warehouseId", "skuId"],
    where: {
      warehouseId: { in: warehouseIds },
      movementType: "OPENING_STOCK",
    },
    _count: { _all: true },
  });

  const confirmedByWhSku = await db.$queryRaw<
    Array<{ warehouseId: string; skuId: string; qty: Prisma.Decimal }>
  >`
    SELECT o."warehouseId" AS "warehouseId",
           l."skuId" AS "skuId",
           SUM(l."quantity") AS qty
    FROM "SalesOrderLine" l
    INNER JOIN "SalesOrder" o ON o."id" = l."orderId"
    WHERE o."storeId" = ${input.storeId}
      AND o."status" = 'CONFIRMED'::"SalesOrderStatus"
      AND o."warehouseId" IN (${Prisma.join(warehouseIds)})
    GROUP BY o."warehouseId", l."skuId"
  `;
  const confirmedMap = new Map(
    confirmedByWhSku.map((r) => [
      `${r.warehouseId}::${r.skuId}`,
      Number(r.qty),
    ]),
  );

  const balanceKeys = new Set(
    balances.map((b) => `${b.warehouseId}::${b.skuId}`),
  );

  for (const bal of balances) {
    const key = `${bal.warehouseId}::${bal.skuId}`;
    const ledger = ledgerByKey.get(key)?.sum ?? 0;
    const onHand = Number(bal.quantityOnHand);
    const reserved = Number(bal.quantityReserved);

    if (
      pushCapped(
        findings,
        findingOnHandVsMovements({
          warehouseId: bal.warehouseId,
          skuId: bal.skuId,
          onHand,
          ledgerSum: ledger,
        }),
        limit,
      )
    ) {
      truncated = true;
      break;
    }

    const confirmedQty = confirmedMap.get(key) ?? 0;
    if (
      pushCapped(
        findings,
        findingReservedVsConfirmed({
          warehouseId: bal.warehouseId,
          skuId: bal.skuId,
          reserved,
          confirmedQty,
        }),
        limit,
      )
    ) {
      truncated = true;
      break;
    }

    if (
      reserved > 0 &&
      warehouseStatus.get(bal.warehouseId) === "inactive" &&
      pushCapped(
        findings,
        {
          code: "RESERVED_ON_INACTIVE_WAREHOUSE",
          severity: "warning",
          warehouseId: bal.warehouseId,
          skuId: bal.skuId,
          message: `Warehouse is inactive but still has reserved quantity ${reserved}.`,
          expected: 0,
          actual: reserved,
        },
        limit,
      )
    ) {
      truncated = true;
      break;
    }
  }

  if (!truncated) {
    for (const row of openingCounts) {
      if (
        pushCapped(
          findings,
          findingDuplicateOpening({
            warehouseId: row.warehouseId,
            skuId: row.skuId,
            openingCount: row._count._all,
          }),
          limit,
        )
      ) {
        truncated = true;
        break;
      }
    }
  }

  if (!truncated) {
    for (const [key, ledger] of ledgerByKey) {
      if (balanceKeys.has(key)) continue;
      if (compareDecimalLike(ledger.sum, 0)) continue;
      const [warehouseId, skuId] = key.split("::") as [string, string];
      if (
        pushCapped(
          findings,
          {
            code: "ORPHAN_MOVEMENTS_NO_BALANCE",
            severity: "warning",
            warehouseId,
            skuId,
            message: `Movements sum to ${ledger.sum} but no InventoryBalance row exists.`,
            expected: ledger.sum,
            actual: null,
          },
          limit,
        )
      ) {
        truncated = true;
        break;
      }
    }
  }

  let movementsScanned = movementSums.reduce((n, r) => n + r._count._all, 0);

  if (!truncated && !input.skipMovementChain) {
    const movements = await db.stockMovement.findMany({
      where: { warehouseId: { in: warehouseIds } },
      orderBy: [{ warehouseId: "asc" }, { skuId: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        warehouseId: true,
        skuId: true,
        quantityBefore: true,
        quantityDelta: true,
        quantityAfter: true,
      },
    });
    movementsScanned = movements.length;

    for (const m of movements) {
      if (
        pushCapped(
          findings,
          findingMovementChainBreak({
            warehouseId: m.warehouseId,
            skuId: m.skuId,
            movementId: m.id,
            quantityBefore: Number(m.quantityBefore),
            quantityDelta: Number(m.quantityDelta),
            quantityAfter: Number(m.quantityAfter),
          }),
          limit,
        )
      ) {
        truncated = true;
        break;
      }
    }
  }

  const summary = emptySummary();
  for (const f of findings) {
    summary[f.code] += 1;
  }

  return {
    storeId: input.storeId,
    warehouseId: input.warehouseId ?? null,
    checkedAt: new Date().toISOString(),
    balancesScanned: balances.length,
    movementsScanned,
    findings,
    truncated,
    summary,
  };
}
