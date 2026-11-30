import type { ProductStatus, ProductType, Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import {
  applyStockChange,
  type ApplyStockChangeResult,
} from "@/server/inventory/apply-stock-change";
import {
  fail,
  InventoryError,
  type InventoryErrorCode,
} from "@/server/inventory/inventory-errors";
import { isOpeningStockUniqueViolation } from "@/server/inventory/opening-stock-exclusivity";
import {
  assertCommitmentAllowed,
  evaluateCommitment,
} from "@/server/catalogue/commitment-eligibility";
import { lockSkusForShare } from "@/server/catalogue/sku-lock";
import type {
  AdjustStockBody,
  OpeningStockBody,
  ReceiveStockBody,
} from "@/lib/validations/inventory";
import {
  assertNonNegativeQuantityForProductMode,
  assertQuantityForProductMode,
} from "@/server/catalogue/quantity-policy";
import { isPositiveQuantity } from "@/lib/quantity";

export type StockMutationOk = {
  ok: true;
  balanceId: string;
  warehouseId: string;
  skuId: string;
  quantityBefore: number;
  quantityAfter: number;
  quantityDelta: number;
  movementId: string;
};

export type StockMutationErr = {
  ok: false;
  status: number;
  code: InventoryErrorCode;
  error: string;
};

export type StockMutationResult = StockMutationOk | StockMutationErr;

export type PhysicalDirection = "increase" | "decrease";

export type PhysicalGateContext = {
  warehouseStatus: string;
  productStatus: ProductStatus;
  productType: ProductType;
};

function toErr(e: unknown): StockMutationErr {
  if (e instanceof InventoryError) {
    return {
      ok: false,
      status: e.httpStatus,
      code: e.code,
      error: e.message,
    };
  }
  throw e;
}

/**
 * Physical gate (inventory-owned): applies to every stock movement, including
 * execution of committed work after the product left active (D-1). Lifecycle
 * and store enablement for NEW work belong to the commitment gate
 * (server/catalogue/commitment-eligibility.ts).
 */
export function assertPhysicalMutationAllowed(
  direction: PhysicalDirection,
  ctx: PhysicalGateContext,
): void {
  if (ctx.warehouseStatus !== "active") {
    fail("WAREHOUSE_INACTIVE", "Warehouse is inactive; stock mutations blocked.");
  }

  if (ctx.productType !== "stocked") {
    fail(
      "SKU_NOT_STOCKABLE",
      "Product is not stocked; inventory mutations are blocked.",
    );
  }

  if (direction === "decrease" && ctx.productStatus === "draft") {
    fail(
      "PRODUCT_STATUS_BLOCKED",
      "Draft products cannot have inventory adjustments.",
    );
  }
}

export async function loadMutationContext(
  warehouseId: string,
  skuId: string,
  db: Prisma.TransactionClient = prisma,
) {
  const warehouse = await db.warehouse.findUnique({
    where: { id: warehouseId },
    select: {
      id: true,
      storeId: true,
      status: true,
      store: { select: { organizationId: true } },
    },
  });
  if (!warehouse) {
    fail("WAREHOUSE_NOT_FOUND", "Warehouse not found.");
  }

  const sku = await db.sku.findFirst({
    where: {
      id: skuId,
      organizationId: warehouse.store.organizationId,
    },
    select: {
      id: true,
      organizationId: true,
      productId: true,
      product: {
        select: {
          status: true,
          type: true,
          quantityMode: true,
        },
      },
    },
  });
  if (!sku) {
    fail("SKU_NOT_FOUND", "SKU not found.");
  }

  return { warehouse, sku };
}

async function authorizeWrite(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    fail("FORBIDDEN", "Forbidden");
  }
}

export function physicalGateFromCtx(
  ctx: Awaited<ReturnType<typeof loadMutationContext>>,
): PhysicalGateContext {
  return {
    warehouseStatus: ctx.warehouse.status,
    productStatus: ctx.sku.product.status,
    productType: ctx.sku.product.type,
  };
}

/**
 * Inbound direct stock (opening, manual receive, adjust up): commitment gate
 * `stock_in` under SKU share lock, then the physical gate on fresh reads.
 * Exported for G23 import atomic transactions that compose with applyStockChange.
 */
export async function assertStockInAllowed(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  skuId: string,
): Promise<void> {
  await lockSkusForShare(tx, [skuId]);
  const ctx = await loadMutationContext(warehouseId, skuId, tx);
  await assertCommitmentAllowed(tx, {
    organizationId: ctx.warehouse.store.organizationId,
    storeId: ctx.warehouse.storeId,
    skuIds: [skuId],
    operation: "stock_in",
  });
  assertPhysicalMutationAllowed("increase", physicalGateFromCtx(ctx));
}

export type OpeningStockInTxInput = {
  warehouseId: string;
  skuId: string;
  quantity: number;
  notes?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  createdById: string;
};

/**
 * Transaction-aware opening stock (G23 import atomic row posting).
 * Caller must authorize before entering the txn. Reuses applyStockChange + G1.
 */
export async function initializeOpeningStockInTx(
  tx: Prisma.TransactionClient,
  input: OpeningStockInTxInput,
): Promise<ApplyStockChangeResult> {
  if (!isPositiveQuantity(input.quantity)) {
    fail(
      "INVALID_QUANTITY",
      "Opening stock quantity must be greater than zero with at most 4 decimal places.",
    );
  }
  const sku = await tx.sku.findFirst({
    where: { id: input.skuId },
    select: { product: { select: { quantityMode: true } } },
  });
  if (!sku) {
    fail("SKU_NOT_FOUND", "SKU not found.");
  }
  assertQuantityForProductMode(
    input.quantity,
    sku.product.quantityMode,
    "Opening stock",
  );
  await assertStockInAllowed(tx, input.warehouseId, input.skuId);
  // Opening exclusivity (G1): applyStockChange locks the balance row, asserts
  // no OPENING_STOCK, then inserts. Partial unique index is the final guard.
  return applyStockChange(tx, {
    warehouseId: input.warehouseId,
    skuId: input.skuId,
    movementType: "OPENING_STOCK",
    quantityDelta: input.quantity,
    notes: input.notes ?? null,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    createdById: input.createdById,
  });
}

export async function initializeOpeningStock(
  actor: PolicyUser,
  input: OpeningStockBody,
): Promise<StockMutationResult> {
  try {
    const ctx = await loadMutationContext(input.warehouseId, input.skuId);
    await authorizeWrite(actor, ctx.warehouse.storeId);

    assertQuantityForProductMode(
      input.quantity,
      ctx.sku.product.quantityMode,
      "Opening stock",
    );

    const applied = await prisma.$transaction(
      async (tx) =>
        initializeOpeningStockInTx(tx, {
          warehouseId: input.warehouseId,
          skuId: input.skuId,
          quantity: input.quantity,
          notes: input.notes ?? null,
          referenceType: input.referenceType ?? null,
          referenceId: input.referenceId ?? null,
          createdById: actor.id,
        }),
      // Concurrent openers serialize on the balance row; allow waiters past the
      // default 5s interactive timeout (matches other inventory PG tests).
      { maxWait: 20_000, timeout: 20_000 },
    );

    return {
      ok: true,
      ...applied,
      warehouseId: input.warehouseId,
      skuId: input.skuId,
    };
  } catch (e) {
    if (isOpeningStockUniqueViolation(e)) {
      return {
        ok: false,
        status: 409,
        code: "OPENING_ALREADY_SET",
        error: "Opening stock already set for this warehouse and SKU.",
      };
    }
    return toErr(e);
  }
}

async function assertOpeningExists(
  tx: {
    stockMovement: {
      findFirst: (args: {
        where: {
          warehouseId: string;
          skuId: string;
          movementType: "OPENING_STOCK";
        };
        select: { id: true };
      }) => Promise<{ id: string } | null>;
    };
  },
  warehouseId: string,
  skuId: string,
): Promise<void> {
  const opening = await tx.stockMovement.findFirst({
    where: {
      warehouseId,
      skuId,
      movementType: "OPENING_STOCK",
    },
    select: { id: true },
  });
  if (!opening) {
    fail(
      "OPENING_REQUIRED",
      "Set opening stock for this warehouse and SKU before receive or adjust.",
    );
  }
}

export type ReceiveStockInTxInput = {
  warehouseId: string;
  skuId: string;
  quantity: number;
  notes?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  createdById: string;
};

/**
 * Transaction-aware receipt for ad-hoc inventory receive and PO receive.
 * Caller must authorize and apply lifecycle gates before entering the txn.
 */
export async function receiveStockInTx(
  tx: Prisma.TransactionClient,
  input: ReceiveStockInTxInput,
): Promise<ApplyStockChangeResult> {
  if (!isPositiveQuantity(input.quantity)) {
    fail(
      "INVALID_QUANTITY",
      "Receipt quantity must be greater than zero with at most 4 decimal places.",
    );
  }
  const sku = await tx.sku.findFirst({
    where: { id: input.skuId },
    select: { product: { select: { quantityMode: true } } },
  });
  if (!sku) {
    fail("SKU_NOT_FOUND", "SKU not found.");
  }
  assertQuantityForProductMode(
    input.quantity,
    sku.product.quantityMode,
    "Receipt",
  );
  await assertOpeningExists(tx, input.warehouseId, input.skuId);
  return applyStockChange(tx, {
    warehouseId: input.warehouseId,
    skuId: input.skuId,
    movementType: "RECEIPT",
    quantityDelta: input.quantity,
    notes: input.notes ?? null,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    createdById: input.createdById,
  });
}

export async function receiveStock(
  actor: PolicyUser,
  input: ReceiveStockBody,
): Promise<StockMutationResult> {
  try {
    const ctx = await loadMutationContext(input.warehouseId, input.skuId);
    await authorizeWrite(actor, ctx.warehouse.storeId);

    assertQuantityForProductMode(
      input.quantity,
      ctx.sku.product.quantityMode,
      "Receipt",
    );

    const applied = await prisma.$transaction(async (tx) => {
      await assertStockInAllowed(tx, input.warehouseId, input.skuId);
      return receiveStockInTx(tx, {
        warehouseId: input.warehouseId,
        skuId: input.skuId,
        quantity: input.quantity,
        notes: input.notes ?? null,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        createdById: actor.id,
      });
    });

    return {
      ok: true,
      ...applied,
      warehouseId: input.warehouseId,
      skuId: input.skuId,
    };
  } catch (e) {
    return toErr(e);
  }
}

export async function adjustStock(
  actor: PolicyUser,
  input: AdjustStockBody,
): Promise<StockMutationResult> {
  try {
    const ctx = await loadMutationContext(input.warehouseId, input.skuId);
    await authorizeWrite(actor, ctx.warehouse.storeId);

    const mode = ctx.sku.product.quantityMode;
    // Validate magnitude against quantityMode before any inventory write.
    // Deltas may be negative; mode rules apply to the absolute quantity.
    if (input.mode === "delta") {
      assertQuantityForProductMode(
        Math.abs(input.quantityDelta!),
        mode,
        "Adjustment",
      );
    } else {
      assertNonNegativeQuantityForProductMode(
        input.countedQuantity!,
        mode,
        "Counted quantity",
      );
    }

    const applied = await prisma.$transaction(async (tx) => {
      // setTo learns its direction only under the balance lock, so the
      // stock_in eligibility is read up front (Sku lock before balance lock)
      // and enforced in assertDelta.
      await lockSkusForShare(tx, [input.skuId]);
      const fresh = await loadMutationContext(input.warehouseId, input.skuId, tx);
      const gate = physicalGateFromCtx(fresh);
      const stockIn = await evaluateCommitment(tx, {
        organizationId: fresh.warehouse.store.organizationId,
        storeId: fresh.warehouse.storeId,
        skuIds: [input.skuId],
        operation: "stock_in",
      });
      const assertDirection = (delta: number) => {
        if (delta > 0) {
          if (!stockIn.ok) fail(stockIn.code, stockIn.message);
          assertPhysicalMutationAllowed("increase", gate);
        } else {
          assertPhysicalMutationAllowed("decrease", gate);
        }
      };

      if (input.mode === "delta") assertDirection(input.quantityDelta!);
      await assertOpeningExists(tx, input.warehouseId, input.skuId);

      if (input.mode === "setTo") {
        return applyStockChange(tx, {
          warehouseId: input.warehouseId,
          skuId: input.skuId,
          movementType: "ADJUSTMENT",
          setToQuantity: input.countedQuantity!,
          reasonCode: input.reasonCode,
          notes: input.notes ?? null,
          createdById: actor.id,
          assertDelta: assertDirection,
        });
      }

      return applyStockChange(tx, {
        warehouseId: input.warehouseId,
        skuId: input.skuId,
        movementType: "ADJUSTMENT",
        quantityDelta: input.quantityDelta!,
        reasonCode: input.reasonCode,
        notes: input.notes ?? null,
        createdById: actor.id,
      });
    });

    return {
      ok: true,
      ...applied,
      warehouseId: input.warehouseId,
      skuId: input.skuId,
    };
  } catch (e) {
    return toErr(e);
  }
}
