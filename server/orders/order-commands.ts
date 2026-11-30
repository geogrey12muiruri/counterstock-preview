import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type {
  CancelOrderBody,
  CreateOrderBody,
  UpdateDraftOrderBody,
} from "@/lib/validations/order";
import { prisma } from "@/server/db/client";
import { lockSalesOrder } from "@/server/inventory/document-lock";
import { assertPhysicalMutationAllowed } from "@/server/inventory/inventory-commands";
import {
  assertCommitmentAllowed,
  loadSkuProductState,
  productLineSnapshotFields,
} from "@/server/catalogue/commitment-eligibility";
import {
  fail,
  InventoryError,
  type InventoryErrorCode,
} from "@/server/inventory/inventory-errors";
import {
  consumeReservedStock,
  releaseReservedQuantity,
  reserveQuantity,
  sortLinesForLocking,
} from "@/server/inventory/reserve-stock";
import { isPositiveQuantity } from "@/lib/quantity";
import { assertQuantityForProductMode } from "@/server/catalogue/quantity-policy";
import { canInStore } from "@/server/tenancy/store-access";

const REF_TYPE = "sales_order";

export type OrderCommandOk = {
  ok: true;
  orderId: string;
  status: string;
};

export type OrderCommandErr = {
  ok: false;
  status: number;
  code: InventoryErrorCode;
  error: string;
};

export type OrderCommandResult = OrderCommandOk | OrderCommandErr;

function toErr(e: unknown): OrderCommandErr {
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

function dec(n: Prisma.Decimal | number | string): number {
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

type LineInput = { skuId: string; quantity: number; unitPrice: number };

/** POS sales are fulfilled at checkout — counter lifecycle must not mutate them. */
function assertCounterLifecycleAllowed(channel: string): void {
  if (channel === "POS") {
    fail(
      "ORDER_INVALID_STATUS",
      "POS till sales cannot be confirmed, fulfilled, or cancelled through the counter order lifecycle.",
    );
  }
}

function normalizeLines(lines: LineInput[]): LineInput[] {
  if (lines.length === 0) {
    fail("ORDER_EMPTY", "Add at least one order line.");
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.skuId)) {
      fail("ORDER_DUPLICATE_SKU", "Each SKU may appear only once on an order.");
    }
    seen.add(line.skuId);
    if (!isPositiveQuantity(line.quantity)) {
      fail(
        "INVALID_QUANTITY",
        "Line quantities must be greater than zero with at most 4 decimal places.",
      );
    }
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
      fail("INVALID_QUANTITY", "Unit price must be a non-negative number.");
    }
  }
  return lines;
}

async function authorizeOrdersWrite(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "orders.write", storeId))) {
    fail("FORBIDDEN", "Forbidden");
  }
}

/** After loading an order by id — deny without leaking cross-tenant existence. */
async function authorizeOrdersWriteOnLoadedOrder(
  actor: PolicyUser,
  storeId: string,
) {
  if (!(await canInStore(actor, "orders.write", storeId))) {
    fail("ORDER_NOT_FOUND", "Order not found.");
  }
}

async function authorizeStockWriteOnLoadedOrder(
  actor: PolicyUser,
  storeId: string,
) {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    fail("ORDER_NOT_FOUND", "Order not found.");
  }
}

async function assertOpeningExists(
  tx: Prisma.TransactionClient,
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
      "Set opening stock for this warehouse and SKU before confirming or fulfilling a sale.",
    );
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
  if (warehouse.status !== "active") {
    fail("WAREHOUSE_INACTIVE", `Warehouse "${warehouse.name}" is inactive.`);
  }
  return warehouse;
}

async function assertCustomerForStore(
  customerId: string | null | undefined,
  storeId: string,
  requireActive: boolean,
): Promise<string | null> {
  if (!customerId) return null;
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, storeId: true, status: true },
  });
  if (!customer || customer.storeId !== storeId) {
    fail("CUSTOMER_NOT_FOUND", "Customer not found in this store.");
  }
  if (requireActive && customer.status !== "active") {
    fail("CUSTOMER_INACTIVE", "Customer is archived.");
  }
  return customer.id;
}

/**
 * Create a DRAFT sales order (no stock impact).
 */
export async function createOrder(
  actor: PolicyUser,
  storeId: string,
  input: CreateOrderBody,
): Promise<OrderCommandResult> {
  try {
    const lines = normalizeLines(input.lines);
    const warehouse = await loadWarehouse(input.warehouseId);
    if (warehouse.storeId !== storeId) {
      fail(
        "WAREHOUSE_STORE_MISMATCH",
        "Warehouse does not belong to the active store.",
      );
    }
    await authorizeOrdersWrite(actor, storeId);
    const customerId = await assertCustomerForStore(
      input.customerId,
      storeId,
      true,
    );

    const organizationId = warehouse.store.organizationId;
    const order = await prisma.$transaction(async (tx) => {
      await assertCommitmentAllowed(tx, {
        organizationId,
        storeId,
        skuIds: lines.map((l) => l.skuId),
        operation: "sale",
        lock: "share",
      });
      const products = await loadSkuProductState(
        tx,
        organizationId,
        lines.map((l) => l.skuId),
      );
      for (const line of lines) {
        assertQuantityForProductMode(
          line.quantity,
          products.get(line.skuId)!.quantityMode,
        );
      }
      return tx.salesOrder.create({
        data: {
          organizationId,
          storeId,
          warehouseId: warehouse.id,
          customerId,
          status: "DRAFT",
          notes: input.notes ?? null,
          createdById: actor.id,
          lines: {
            create: lines.map((l) => {
              const product = products.get(l.skuId)!;
              return {
                organizationId,
                skuId: l.skuId,
                quantity: new Prisma.Decimal(l.quantity),
                unitPrice: new Prisma.Decimal(l.unitPrice),
                ...productLineSnapshotFields(product),
              };
            }),
          },
        },
        select: { id: true, status: true },
      });
    });

    return { ok: true, orderId: order.id, status: order.status };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Replace draft customer/notes/lines while status is DRAFT.
 * Warehouse is fixed at create time (one warehouse per order).
 */
export async function updateDraftOrder(
  actor: PolicyUser,
  orderId: string,
  input: UpdateDraftOrderBody,
): Promise<OrderCommandResult> {
  try {
    const existing = await prisma.salesOrder.findUnique({
      where: { id: orderId },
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
      fail("ORDER_NOT_FOUND", "Order not found.");
    }
    await authorizeOrdersWriteOnLoadedOrder(actor, existing.storeId);
    if (existing.status !== "DRAFT") {
      fail("ORDER_INVALID_STATUS", "Only draft orders can be edited.");
    }

    if (existing.warehouse.status !== "active") {
      fail(
        "WAREHOUSE_INACTIVE",
        `Warehouse "${existing.warehouse.name}" is inactive.`,
      );
    }

    const lines = input.lines ? normalizeLines(input.lines) : null;

    let customerId: string | null | undefined = undefined;
    if (input.customerId !== undefined) {
      customerId = await assertCustomerForStore(
        input.customerId,
        existing.storeId,
        input.customerId !== null,
      );
    }

    await prisma.$transaction(async (tx) => {
      await lockSalesOrder(tx, orderId);
      const current = await tx.salesOrder.findUnique({
        where: { id: orderId },
        select: { status: true },
      });
      if (current?.status !== "DRAFT") {
        fail("ORDER_INVALID_STATUS", "Only draft orders can be edited.");
      }
      let products:
        | Awaited<ReturnType<typeof loadSkuProductState>>
        | null = null;
      if (lines) {
        await assertCommitmentAllowed(tx, {
          organizationId: existing.store.organizationId,
          storeId: existing.storeId,
          skuIds: lines.map((l) => l.skuId),
          operation: "sale",
          lock: "share",
        });
        products = await loadSkuProductState(
          tx,
          existing.store.organizationId,
          lines.map((l) => l.skuId),
        );
        for (const line of lines) {
          assertQuantityForProductMode(
            line.quantity,
            products.get(line.skuId)!.quantityMode,
          );
        }
      }
      await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
          ...(customerId !== undefined ? { customerId } : {}),
        },
      });
      if (lines && products) {
        await tx.salesOrderLine.deleteMany({ where: { orderId } });
        await tx.salesOrderLine.createMany({
          data: lines.map((l) => {
            const product = products!.get(l.skuId)!;
            return {
              organizationId: existing.store.organizationId,
              orderId,
              skuId: l.skuId,
              quantity: new Prisma.Decimal(l.quantity),
              unitPrice: new Prisma.Decimal(l.unitPrice),
              ...productLineSnapshotFields(product),
            };
          }),
        });
      }
    });

    return { ok: true, orderId, status: "DRAFT" };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Confirm: reserve available stock per line (no movement).
 */
export async function confirmOrder(
  actor: PolicyUser,
  orderId: string,
): Promise<OrderCommandResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockSalesOrder(tx, orderId);
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: {
          lines: true,
          store: { select: { organizationId: true } },
          warehouse: {
            select: { id: true, storeId: true, status: true, name: true },
          },
        },
      });
      if (!order) {
        fail("ORDER_NOT_FOUND", "Order not found.");
      }
      await authorizeOrdersWriteOnLoadedOrder(actor, order.storeId);
      await authorizeStockWriteOnLoadedOrder(actor, order.storeId);
      assertCounterLifecycleAllowed(order.channel);
      if (order.status !== "DRAFT") {
        fail("ORDER_INVALID_STATUS", "Only draft orders can be confirmed.");
      }
      if (order.lines.length === 0) {
        fail("ORDER_EMPTY", "Order has no lines.");
      }

      if (order.warehouse.status !== "active") {
        fail(
          "WAREHOUSE_INACTIVE",
          `Warehouse "${order.warehouse.name}" is inactive.`,
        );
      }

      const types = await assertCommitmentAllowed(tx, {
        organizationId: order.store.organizationId,
        storeId: order.storeId,
        skuIds: order.lines.map((l) => l.skuId),
        operation: "sale",
        lock: "share",
      });

      for (const line of sortLinesForLocking(order.lines)) {
        if (types.get(line.skuId) !== "stocked") continue;
        const qty = dec(line.quantity);
        await assertOpeningExists(tx, order.warehouseId, line.skuId);
        await reserveQuantity(tx, order.warehouseId, line.skuId, qty);
      }

      await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          status: "CONFIRMED",
          confirmedAt: new Date(),
          confirmedById: actor.id,
        },
      });

      return { orderId, status: "CONFIRMED" as const };
    });

    return { ok: true, ...result };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Fulfill: consume each stocked line's reservation (on-hand and reserved
 * decrease together in one statement, SALE movement in the same tx).
 */
export async function fulfillOrder(
  actor: PolicyUser,
  orderId: string,
): Promise<OrderCommandResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockSalesOrder(tx, orderId);
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: {
          lines: true,
          store: { select: { organizationId: true } },
          warehouse: {
            select: { id: true, storeId: true, status: true, name: true },
          },
        },
      });
      if (!order) {
        fail("ORDER_NOT_FOUND", "Order not found.");
      }
      await authorizeOrdersWriteOnLoadedOrder(actor, order.storeId);
      await authorizeStockWriteOnLoadedOrder(actor, order.storeId);
      assertCounterLifecycleAllowed(order.channel);
      if (order.status !== "CONFIRMED") {
        fail("ORDER_INVALID_STATUS", "Only confirmed orders can be fulfilled.");
      }
      if (order.lines.length === 0) {
        fail("ORDER_EMPTY", "Order has no lines.");
      }

      if (order.warehouse.status !== "active") {
        fail(
          "WAREHOUSE_INACTIVE",
          `Warehouse "${order.warehouse.name}" is inactive.`,
        );
      }

      // Execution of committed work: physical gate only, no lifecycle/PSC (D-1).
      const products = await loadSkuProductState(
        tx,
        order.store.organizationId,
        order.lines.map((l) => l.skuId),
      );

      for (const line of sortLinesForLocking(order.lines)) {
        const product = products.get(line.skuId)!;
        if (product.type !== "stocked") continue;
        const qty = dec(line.quantity);
        assertPhysicalMutationAllowed("decrease", {
          warehouseStatus: order.warehouse.status,
          productStatus: product.status,
          productType: product.type,
        });
        await assertOpeningExists(tx, order.warehouseId, line.skuId);

        await consumeReservedStock(tx, {
          warehouseId: order.warehouseId,
          skuId: line.skuId,
          quantity: qty,
          movementType: "SALE",
          notes: order.notes,
          referenceType: REF_TYPE,
          referenceId: order.id,
          createdById: actor.id,
        });
      }

      await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          status: "FULFILLED",
          fulfilledAt: new Date(),
          fulfilledById: actor.id,
        },
      });

      return { orderId, status: "FULFILLED" as const };
    });

    return { ok: true, ...result };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Cancel draft (status only) or confirmed (release reserves).
 */
export async function cancelOrder(
  actor: PolicyUser,
  orderId: string,
  input: CancelOrderBody = {},
): Promise<OrderCommandResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockSalesOrder(tx, orderId);
      const order = await tx.salesOrder.findUnique({
        where: { id: orderId },
        include: {
          lines: true,
          store: { select: { organizationId: true } },
          warehouse: {
            select: { id: true, storeId: true, status: true, name: true },
          },
        },
      });
      if (!order) {
        fail("ORDER_NOT_FOUND", "Order not found.");
      }
      await authorizeOrdersWriteOnLoadedOrder(actor, order.storeId);
      assertCounterLifecycleAllowed(order.channel);
      if (order.status !== "DRAFT" && order.status !== "CONFIRMED") {
        fail(
          "ORDER_INVALID_STATUS",
          "Only draft or confirmed orders can be cancelled.",
        );
      }

      if (order.status === "CONFIRMED") {
        await authorizeStockWriteOnLoadedOrder(actor, order.storeId);
        const products = await loadSkuProductState(
          tx,
          order.store.organizationId,
          order.lines.map((l) => l.skuId),
        );
        for (const line of sortLinesForLocking(order.lines)) {
          if (products.get(line.skuId)!.type !== "stocked") continue;
          const qty = dec(line.quantity);
          await releaseReservedQuantity(tx, order.warehouseId, line.skuId, qty);
        }
      }

      await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledById: actor.id,
          cancelReason: input.reason ?? null,
        },
      });

      return { orderId, status: "CANCELLED" as const };
    });

    return { ok: true, ...result };
  } catch (e) {
    return toErr(e);
  }
}
