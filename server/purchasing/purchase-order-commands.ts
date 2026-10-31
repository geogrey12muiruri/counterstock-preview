import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import { isPositiveQuantity } from "@/lib/quantity";
import type {
  CancelPurchaseOrderBody,
  CreatePurchaseOrderBody,
  ReceivePurchaseOrderBody,
  UpdateDraftPurchaseOrderBody,
} from "@/lib/validations/purchasing";
import { prisma } from "@/server/db/client";
import {
  assertPhysicalMutationAllowed,
  receiveStockInTx,
} from "@/server/inventory/inventory-commands";
import {
  assertCommitmentAllowed,
  loadSkuProductState,
} from "@/server/catalogue/commitment-eligibility";
import {
  assertLineQuantitiesForProductModes,
  assertQuantityForProductMode,
} from "@/server/catalogue/quantity-policy";
import {
  fail,
  InventoryError,
  type InventoryErrorCode,
} from "@/server/inventory/inventory-errors";
import { canInStore } from "@/server/tenancy/store-access";
import { lockPurchaseOrder } from "@/server/inventory/document-lock";
import { sortLinesForLocking } from "@/server/inventory/reserve-stock";

const REF_TYPE = "purchase_receipt";

export type PoCommandOk = {
  ok: true;
  purchaseOrderId: string;
  status: string;
  receiptId?: string;
};

export type PoCommandErr = {
  ok: false;
  status: number;
  code: InventoryErrorCode;
  error: string;
};

export type PoCommandResult = PoCommandOk | PoCommandErr;

type LineInput = {
  skuId: string;
  quantityOrdered: number;
  unitCost: number;
};

function toErr(e: unknown): PoCommandErr {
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

function normalizeLines(lines: LineInput[]): LineInput[] {
  if (lines.length === 0) {
    fail("PO_EMPTY", "Add at least one purchase order line.");
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.skuId)) {
      fail(
        "PO_DUPLICATE_SKU",
        "Each SKU may appear only once on a purchase order.",
      );
    }
    seen.add(line.skuId);
    if (!isPositiveQuantity(line.quantityOrdered)) {
      fail(
        "INVALID_QUANTITY",
        "Ordered quantities must be greater than zero with at most 4 decimal places.",
      );
    }
    if (!Number.isFinite(line.unitCost) || line.unitCost < 0) {
      fail("INVALID_QUANTITY", "Unit cost must be a non-negative number.");
    }
  }
  return lines;
}

async function authorizePurchasingWrite(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "purchasing.write", storeId))) {
    fail("FORBIDDEN", "Forbidden");
  }
}

async function authorizePurchasingWriteOnLoaded(
  actor: PolicyUser,
  storeId: string,
) {
  if (!(await canInStore(actor, "purchasing.write", storeId))) {
    fail("PO_NOT_FOUND", "Purchase order not found.");
  }
}

async function authorizeReceive(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "purchasing.write", storeId))) {
    fail("PO_NOT_FOUND", "Purchase order not found.");
  }
  if (!(await canInStore(actor, "stock.write", storeId))) {
    fail("PO_NOT_FOUND", "Purchase order not found.");
  }
}

async function loadWarehouse(warehouseId: string) {
  const warehouse = await prisma.warehouse.findUnique({
    where: { id: warehouseId },
    select: {
      id: true,
      storeId: true,
      status: true,
      name: true,
      store: { select: { organizationId: true } },
    },
  });
  if (!warehouse) {
    fail("WAREHOUSE_NOT_FOUND", "Warehouse not found.");
  }
  return warehouse;
}

async function assertSupplierForStore(
  supplierId: string,
  storeId: string,
  requireActive: boolean,
) {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, storeId: true, status: true },
  });
  if (!supplier || supplier.storeId !== storeId) {
    fail("SUPPLIER_NOT_FOUND", "Supplier not found in this store.");
  }
  if (requireActive && supplier.status !== "active") {
    fail("SUPPLIER_INACTIVE", "Supplier is archived.");
  }
  return supplier.id;
}

export async function createPurchaseOrder(
  actor: PolicyUser,
  storeId: string,
  input: CreatePurchaseOrderBody,
): Promise<PoCommandResult> {
  try {
    const lines = normalizeLines(input.lines);
    const warehouse = await loadWarehouse(input.warehouseId);
    if (warehouse.storeId !== storeId) {
      fail(
        "WAREHOUSE_STORE_MISMATCH",
        "Warehouse does not belong to the active store.",
      );
    }
    if (warehouse.status !== "active") {
      fail("WAREHOUSE_INACTIVE", `Warehouse "${warehouse.name}" is inactive.`);
    }
    await authorizePurchasingWrite(actor, storeId);
    await assertSupplierForStore(input.supplierId, storeId, true);

    const organizationId = warehouse.store.organizationId;
    const order = await prisma.$transaction(async (tx) => {
      await assertCommitmentAllowed(tx, {
        organizationId,
        storeId,
        skuIds: lines.map((l) => l.skuId),
        operation: "purchase",
        lock: "share",
      });
      const products = await loadSkuProductState(
        tx,
        organizationId,
        lines.map((l) => l.skuId),
      );
      assertLineQuantitiesForProductModes(
        lines.map((l) => ({ skuId: l.skuId, quantity: l.quantityOrdered })),
        products,
        "Ordered quantity",
      );
      return tx.purchaseOrder.create({
        data: {
          organizationId,
          storeId,
          supplierId: input.supplierId,
          warehouseId: warehouse.id,
          status: "DRAFT",
          notes: input.notes ?? null,
          createdById: actor.id,
          lines: {
            create: lines.map((l) => ({
              organizationId,
              skuId: l.skuId,
              quantityOrdered: new Prisma.Decimal(l.quantityOrdered),
              unitCost: new Prisma.Decimal(l.unitCost),
            })),
          },
        },
        select: { id: true, status: true },
      });
    });

    return {
      ok: true,
      purchaseOrderId: order.id,
      status: order.status,
    };
  } catch (e) {
    return toErr(e);
  }
}

export async function updateDraftPurchaseOrder(
  actor: PolicyUser,
  purchaseOrderId: string,
  input: UpdateDraftPurchaseOrderBody,
): Promise<PoCommandResult> {
  try {
    const existing = await prisma.purchaseOrder.findUnique({
      where: { id: purchaseOrderId },
      select: {
        id: true,
        status: true,
        storeId: true,
        warehouseId: true,
        store: { select: { organizationId: true } },
        warehouse: {
          select: { id: true, storeId: true, status: true, name: true },
        },
      },
    });
    if (!existing) {
      fail("PO_NOT_FOUND", "Purchase order not found.");
    }
    await authorizePurchasingWriteOnLoaded(actor, existing.storeId);
    if (existing.status !== "DRAFT") {
      fail("PO_INVALID_STATUS", "Only draft purchase orders can be edited.");
    }

    if (existing.warehouse.status !== "active") {
      fail(
        "WAREHOUSE_INACTIVE",
        `Warehouse "${existing.warehouse.name}" is inactive.`,
      );
    }

    if (input.supplierId) {
      await assertSupplierForStore(input.supplierId, existing.storeId, true);
    }

    const lines = input.lines ? normalizeLines(input.lines) : null;

    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, existing.id);
      const current = await tx.purchaseOrder.findUnique({
        where: { id: existing.id },
        select: { status: true },
      });
      if (current?.status !== "DRAFT") {
        fail("PO_INVALID_STATUS", "Only draft purchase orders can be edited.");
      }
      if (lines) {
        await assertCommitmentAllowed(tx, {
          organizationId: existing.store.organizationId,
          storeId: existing.storeId,
          skuIds: lines.map((l) => l.skuId),
          operation: "purchase",
          lock: "share",
        });
        const products = await loadSkuProductState(
          tx,
          existing.store.organizationId,
          lines.map((l) => l.skuId),
        );
        assertLineQuantitiesForProductModes(
          lines.map((l) => ({ skuId: l.skuId, quantity: l.quantityOrdered })),
          products,
          "Ordered quantity",
        );
      }
      await tx.purchaseOrder.update({
        where: { id: existing.id },
        data: {
          ...(input.supplierId ? { supplierId: input.supplierId } : {}),
          ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
        },
      });

      if (lines) {
        await tx.purchaseOrderLine.deleteMany({
          where: { purchaseOrderId: existing.id },
        });
        await tx.purchaseOrderLine.createMany({
          data: lines.map((l) => ({
            organizationId: existing.store.organizationId,
            purchaseOrderId: existing.id,
            skuId: l.skuId,
            quantityOrdered: new Prisma.Decimal(l.quantityOrdered),
            unitCost: new Prisma.Decimal(l.unitCost),
          })),
        });
      }
    });

    return { ok: true, purchaseOrderId: existing.id, status: "DRAFT" };
  } catch (e) {
    return toErr(e);
  }
}

export async function orderPurchaseOrder(
  actor: PolicyUser,
  purchaseOrderId: string,
): Promise<PoCommandResult> {
  try {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, purchaseOrderId);
      const order = await tx.purchaseOrder.findUnique({
        where: { id: purchaseOrderId },
        include: {
          lines: { select: { id: true, skuId: true } },
          store: { select: { organizationId: true } },
          warehouse: { select: { status: true, name: true } },
        },
      });
      if (!order) {
        fail("PO_NOT_FOUND", "Purchase order not found.");
      }
      await authorizePurchasingWriteOnLoaded(actor, order.storeId);
      if (order.status !== "DRAFT") {
        fail("PO_INVALID_STATUS", "Only draft purchase orders can be ordered.");
      }
      if (order.lines.length === 0) {
        fail("PO_EMPTY", "Purchase order has no lines.");
      }
      if (order.warehouse.status !== "active") {
        fail(
          "WAREHOUSE_INACTIVE",
          `Warehouse "${order.warehouse.name}" is inactive.`,
        );
      }

      await assertCommitmentAllowed(tx, {
        organizationId: order.store.organizationId,
        storeId: order.storeId,
        skuIds: order.lines.map((l) => l.skuId),
        operation: "purchase",
        lock: "share",
      });

      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: {
          status: "ORDERED",
          orderedAt: new Date(),
          orderedById: actor.id,
        },
      });
    });

    return { ok: true, purchaseOrderId, status: "ORDERED" };
  } catch (e) {
    return toErr(e);
  }
}

function dec(n: Prisma.Decimal | number): number {
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

function derivePoStatus(
  lines: Array<{ id: string; quantityOrdered: Prisma.Decimal }>,
  receivedByLine: Map<string, number>,
): "ORDERED" | "PARTIALLY_RECEIVED" | "RECEIVED" {
  let anyReceived = false;
  let allComplete = true;
  for (const line of lines) {
    const ordered = dec(line.quantityOrdered);
    const received = receivedByLine.get(line.id) ?? 0;
    if (received > 0) anyReceived = true;
    if (received < ordered) allComplete = false;
  }
  if (allComplete && anyReceived) return "RECEIVED";
  if (anyReceived) return "PARTIALLY_RECEIVED";
  return "ORDERED";
}

export async function receivePurchaseOrder(
  actor: PolicyUser,
  purchaseOrderId: string,
  input: ReceivePurchaseOrderBody,
): Promise<PoCommandResult> {
  try {
    let receiptId = "";

    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, purchaseOrderId);
      const order = await tx.purchaseOrder.findUnique({
        where: { id: purchaseOrderId },
        include: {
          lines: true,
          store: { select: { organizationId: true } },
          warehouse: {
            select: { id: true, storeId: true, status: true, name: true },
          },
          receipts: {
            include: { lines: true },
          },
        },
      });
      if (!order) {
        fail("PO_NOT_FOUND", "Purchase order not found.");
      }
      await authorizeReceive(actor, order.storeId);
      if (order.status !== "ORDERED" && order.status !== "PARTIALLY_RECEIVED") {
        fail(
          "PO_INVALID_STATUS",
          "Only ordered or partially received purchase orders can be received.",
        );
      }
      if (order.warehouse.status !== "active") {
        fail(
          "WAREHOUSE_INACTIVE",
          `Warehouse "${order.warehouse.name}" is inactive.`,
        );
      }

      const previouslyReceived = new Map<string, number>();
      for (const receipt of order.receipts) {
        for (const rl of receipt.lines) {
          previouslyReceived.set(
            rl.purchaseOrderLineId,
            (previouslyReceived.get(rl.purchaseOrderLineId) ?? 0) +
              dec(rl.quantityReceived),
          );
        }
      }

      const lineById = new Map(order.lines.map((l) => [l.id, l]));
      const receiveSeen = new Set<string>();
      const normalized: Array<{
        purchaseOrderLineId: string;
        skuId: string;
        quantityReceived: number;
      }> = [];

      for (const entry of input.lines) {
        if (receiveSeen.has(entry.purchaseOrderLineId)) {
          fail(
            "PO_DUPLICATE_SKU",
            "Each PO line may appear only once per receipt.",
          );
        }
        receiveSeen.add(entry.purchaseOrderLineId);

        const poLine = lineById.get(entry.purchaseOrderLineId);
        if (!poLine) {
          fail("PO_NOT_FOUND", "Purchase order line not found on this order.");
        }
        if (!isPositiveQuantity(entry.quantityReceived)) {
          fail(
            "INVALID_QUANTITY",
            "Received quantities must be greater than zero with at most 4 decimal places.",
          );
        }

        const prior = previouslyReceived.get(poLine.id) ?? 0;
        const remaining = dec(poLine.quantityOrdered) - prior;
        if (entry.quantityReceived > remaining) {
          fail(
            "OVER_RECEIVE",
            `Cannot receive more than remaining quantity for SKU line (${remaining} remaining).`,
          );
        }

        normalized.push({
          purchaseOrderLineId: poLine.id,
          skuId: poLine.skuId,
          quantityReceived: entry.quantityReceived,
        });
      }

      if (order.warehouse.storeId !== order.storeId) {
        fail("WAREHOUSE_STORE_MISMATCH", "Warehouse store mismatch.");
      }
      // Execution of committed work: physical gate only, no lifecycle/PSC (D-1).
      // Non-stocked lines record the receipt line without a stock movement (D-2).
      const products = await loadSkuProductState(
        tx,
        order.store.organizationId,
        normalized.map((l) => l.skuId),
      );
      for (const line of normalized) {
        const product = products.get(line.skuId)!;
        assertQuantityForProductMode(
          line.quantityReceived,
          product.quantityMode,
          "Received quantity",
        );
        if (product.type !== "stocked") continue;
        assertPhysicalMutationAllowed("increase", {
          warehouseStatus: order.warehouse.status,
          productStatus: product.status,
          productType: product.type,
        });
      }

      const receipt = await tx.purchaseReceipt.create({
        data: {
          purchaseOrderId: order.id,
          notes: input.notes ?? null,
          receivedById: actor.id,
          lines: {
            create: normalized.map((l) => ({
              purchaseOrderLineId: l.purchaseOrderLineId,
              quantityReceived: new Prisma.Decimal(l.quantityReceived),
            })),
          },
        },
        select: { id: true },
      });
      receiptId = receipt.id;

      for (const line of sortLinesForLocking(normalized)) {
        if (products.get(line.skuId)!.type !== "stocked") continue;
        await receiveStockInTx(tx, {
          warehouseId: order.warehouseId,
          skuId: line.skuId,
          quantity: line.quantityReceived,
          notes: input.notes ?? null,
          referenceType: REF_TYPE,
          referenceId: receipt.id,
          createdById: actor.id,
        });
      }

      const nextReceived = new Map(previouslyReceived);
      for (const line of normalized) {
        nextReceived.set(
          line.purchaseOrderLineId,
          (nextReceived.get(line.purchaseOrderLineId) ?? 0) +
            line.quantityReceived,
        );
      }

      const nextStatus = derivePoStatus(order.lines, nextReceived);
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: nextStatus },
      });
    });

    const updated = await prisma.purchaseOrder.findUnique({
      where: { id: purchaseOrderId },
      select: { status: true },
    });

    return {
      ok: true,
      purchaseOrderId,
      status: updated?.status ?? "PARTIALLY_RECEIVED",
      receiptId,
    };
  } catch (e) {
    return toErr(e);
  }
}

export async function cancelPurchaseOrder(
  actor: PolicyUser,
  purchaseOrderId: string,
  input: CancelPurchaseOrderBody = {},
): Promise<PoCommandResult> {
  try {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, purchaseOrderId);
      const order = await tx.purchaseOrder.findUnique({
        where: { id: purchaseOrderId },
        select: { id: true, status: true, storeId: true },
      });
      if (!order) {
        fail("PO_NOT_FOUND", "Purchase order not found.");
      }
      await authorizePurchasingWriteOnLoaded(actor, order.storeId);
      if (
        order.status !== "DRAFT" &&
        order.status !== "ORDERED" &&
        order.status !== "PARTIALLY_RECEIVED"
      ) {
        fail(
          "PO_INVALID_STATUS",
          "Only draft, ordered, or partially received purchase orders can be cancelled.",
        );
      }

      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledById: actor.id,
          cancelReason: input.reason ?? null,
        },
      });
    });

    return { ok: true, purchaseOrderId, status: "CANCELLED" };
  } catch (e) {
    return toErr(e);
  }
}
