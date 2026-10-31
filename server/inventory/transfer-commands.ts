import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import { isPositiveQuantity } from "@/lib/quantity";
import type {
  CancelTransferBody,
  CreateTransferBody,
  UpdateDraftTransferBody,
} from "@/lib/validations/inventory";
import { prisma } from "@/server/db/client";
import { applyStockChange } from "@/server/inventory/apply-stock-change";
import { assertPhysicalMutationAllowed } from "@/server/inventory/inventory-commands";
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
import {
  availableQty,
  sortLinesForLocking,
} from "@/server/inventory/reserve-stock";
import { lockStockTransfer } from "@/server/inventory/document-lock";
import { canInStore } from "@/server/tenancy/store-access";

const REF_TYPE = "stock_transfer";

export type TransferCommandOk = {
  ok: true;
  transferId: string;
  status: string;
};

export type TransferCommandErr = {
  ok: false;
  status: number;
  code: InventoryErrorCode;
  error: string;
};

export type TransferCommandResult = TransferCommandOk | TransferCommandErr;

function toErr(e: unknown): TransferCommandErr {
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

async function authorizeWrite(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    fail("FORBIDDEN", "Forbidden");
  }
}

async function authorizeWriteOnLoadedTransfer(
  actor: PolicyUser,
  storeId: string,
) {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    fail("TRANSFER_NOT_FOUND", "Transfer not found.");
  }
}

type WarehouseRow = {
  id: string;
  storeId: string;
  status: string;
  name: string;
};

async function loadWarehouses(
  fromId: string,
  toId: string,
): Promise<{ from: WarehouseRow; to: WarehouseRow }> {
  const [from, to] = await Promise.all([
    prisma.warehouse.findUnique({
      where: { id: fromId },
      select: { id: true, storeId: true, status: true, name: true },
    }),
    prisma.warehouse.findUnique({
      where: { id: toId },
      select: { id: true, storeId: true, status: true, name: true },
    }),
  ]);
  if (!from || !to) {
    fail("WAREHOUSE_NOT_FOUND", "Warehouse not found.");
  }
  if (from.id === to.id) {
    fail(
      "TRANSFER_SAME_WAREHOUSE",
      "Source and destination warehouses must be different.",
    );
  }
  if (from.storeId !== to.storeId) {
    fail("TRANSFER_CROSS_STORE", "Transfers must stay within the same store.");
  }
  return { from, to };
}

function assertWarehouseActive(w: WarehouseRow, label: string) {
  if (w.status !== "active") {
    fail("WAREHOUSE_INACTIVE", `${label} warehouse "${w.name}" is inactive.`);
  }
}

type LineInput = { skuId: string; quantity: number };

function normalizeLines(lines: LineInput[]): LineInput[] {
  if (lines.length === 0) {
    fail("TRANSFER_EMPTY", "Add at least one transfer line.");
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.skuId)) {
      fail(
        "TRANSFER_DUPLICATE_SKU",
        "Each SKU may appear only once on a transfer.",
      );
    }
    seen.add(line.skuId);
    if (!isPositiveQuantity(line.quantity)) {
      fail(
        "INVALID_QUANTITY",
        "Line quantities must be greater than zero with at most 4 decimal places.",
      );
    }
  }
  return lines;
}

/**
 * Execution of committed transfer work: physical gate only (D-1), plus
 * quantityMode enforcement against the *current* product state (not draft-time).
 */
async function assertPhysicalForLines(
  tx: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
  warehouseStatus: string,
  direction: "increase" | "decrease",
) {
  const products = await loadSkuProductState(tx, organizationId, skuIds);
  for (const skuId of skuIds) {
    const product = products.get(skuId)!;
    assertPhysicalMutationAllowed(direction, {
      warehouseStatus,
      productStatus: product.status,
      productType: product.type,
    });
  }
  return products;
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
      "Set opening stock at the destination warehouse for this SKU before receiving a transfer.",
    );
  }
}

/**
 * Create a DRAFT transfer (no stock impact).
 */
export async function createTransfer(
  actor: PolicyUser,
  input: CreateTransferBody,
): Promise<TransferCommandResult> {
  try {
    const lines = normalizeLines(input.lines);
    const { from, to } = await loadWarehouses(
      input.fromWarehouseId,
      input.toWarehouseId,
    );
    assertWarehouseActive(from, "Source");
    assertWarehouseActive(to, "Destination");
    await authorizeWrite(actor, from.storeId);

    const store = await prisma.store.findUnique({
      where: { id: from.storeId },
      select: { organizationId: true },
    });
    if (!store) {
      fail("STORE_NOT_FOUND", "Store not found.");
    }
    const organizationId = store.organizationId;
    // Both warehouses are in the same store (loadWarehouses), so one PSC check covers both.
    const transfer = await prisma.$transaction(async (tx) => {
      await assertCommitmentAllowed(tx, {
        organizationId,
        storeId: from.storeId,
        skuIds: lines.map((l) => l.skuId),
        operation: "transfer",
        lock: "share",
      });
      const products = await loadSkuProductState(
        tx,
        organizationId,
        lines.map((l) => l.skuId),
      );
      assertLineQuantitiesForProductModes(
        lines.map((l) => ({ skuId: l.skuId, quantity: l.quantity })),
        products,
        "Transfer quantity",
      );
      return tx.stockTransfer.create({
        data: {
          organizationId,
          storeId: from.storeId,
          fromWarehouseId: from.id,
          toWarehouseId: to.id,
          status: "DRAFT",
          notes: input.notes ?? null,
          createdById: actor.id,
          lines: {
            create: lines.map((l) => ({
              organizationId,
              skuId: l.skuId,
              quantityRequested: new Prisma.Decimal(l.quantity),
            })),
          },
        },
        select: { id: true, status: true },
      });
    });

    return {
      ok: true,
      transferId: transfer.id,
      status: transfer.status,
    };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Replace draft notes/lines while status is DRAFT.
 */
export async function updateDraftTransfer(
  actor: PolicyUser,
  transferId: string,
  input: UpdateDraftTransferBody,
): Promise<TransferCommandResult> {
  try {
    const existing = await prisma.stockTransfer.findUnique({
      where: { id: transferId },
      select: {
        id: true,
        status: true,
        fromWarehouseId: true,
        toWarehouseId: true,
        fromWarehouse: {
          select: {
            storeId: true,
            status: true,
            name: true,
            id: true,
            store: { select: { organizationId: true } },
          },
        },
        toWarehouse: {
          select: { storeId: true, status: true, name: true, id: true },
        },
      },
    });
    if (!existing) {
      fail("TRANSFER_NOT_FOUND", "Transfer not found.");
    }
    await authorizeWriteOnLoadedTransfer(actor, existing.fromWarehouse.storeId);
    if (existing.status !== "DRAFT") {
      fail("TRANSFER_INVALID_STATUS", "Only draft transfers can be edited.");
    }

    assertWarehouseActive(
      {
        id: existing.fromWarehouse.id,
        storeId: existing.fromWarehouse.storeId,
        status: existing.fromWarehouse.status,
        name: existing.fromWarehouse.name,
      },
      "Source",
    );
    assertWarehouseActive(
      {
        id: existing.toWarehouse.id,
        storeId: existing.toWarehouse.storeId,
        status: existing.toWarehouse.status,
        name: existing.toWarehouse.name,
      },
      "Destination",
    );

    const lines = input.lines ? normalizeLines(input.lines) : null;

    await prisma.$transaction(async (tx) => {
      await lockStockTransfer(tx, transferId);
      const current = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        select: { status: true },
      });
      if (current?.status !== "DRAFT") {
        fail("TRANSFER_INVALID_STATUS", "Only draft transfers can be edited.");
      }
      if (lines) {
        await assertCommitmentAllowed(tx, {
          organizationId: existing.fromWarehouse.store.organizationId,
          storeId: existing.fromWarehouse.storeId,
          skuIds: lines.map((l) => l.skuId),
          operation: "transfer",
          lock: "share",
        });
        const products = await loadSkuProductState(
          tx,
          existing.fromWarehouse.store.organizationId,
          lines.map((l) => l.skuId),
        );
        assertLineQuantitiesForProductModes(
          lines.map((l) => ({ skuId: l.skuId, quantity: l.quantity })),
          products,
          "Transfer quantity",
        );
      }
      await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
        },
      });
      if (lines) {
        await tx.stockTransferLine.deleteMany({ where: { transferId } });
        await tx.stockTransferLine.createMany({
          data: lines.map((l) => ({
            organizationId: existing.fromWarehouse.store.organizationId,
            transferId,
            skuId: l.skuId,
            quantityRequested: new Prisma.Decimal(l.quantity),
          })),
        });
      }
    });

    return { ok: true, transferId, status: "DRAFT" };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Ship: TRANSFER_OUT at source, lock shipped qty, status IN_TRANSIT.
 */
export async function shipTransfer(
  actor: PolicyUser,
  transferId: string,
): Promise<TransferCommandResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockStockTransfer(tx, transferId);
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        include: {
          lines: true,
          fromWarehouse: {
            select: {
              id: true,
              storeId: true,
              status: true,
              name: true,
              store: { select: { organizationId: true } },
            },
          },
          toWarehouse: {
            select: {
              id: true,
              storeId: true,
              status: true,
              name: true,
              store: { select: { organizationId: true } },
            },
          },
        },
      });
      if (!transfer) {
        fail("TRANSFER_NOT_FOUND", "Transfer not found.");
      }
      if (
        !(await canInStore(
          actor,
          "stock.write",
          transfer.fromWarehouse.storeId,
        ))
      ) {
        fail("TRANSFER_NOT_FOUND", "Transfer not found.");
      }
      if (transfer.status !== "DRAFT") {
        fail("TRANSFER_INVALID_STATUS", "Only draft transfers can be shipped.");
      }
      if (transfer.lines.length === 0) {
        fail("TRANSFER_EMPTY", "Transfer has no lines.");
      }

      assertWarehouseActive(transfer.fromWarehouse, "Source");
      assertWarehouseActive(transfer.toWarehouse, "Destination");

      const skuIds = transfer.lines.map((l) => l.skuId);
      await assertCommitmentAllowed(tx, {
        organizationId: transfer.fromWarehouse.store.organizationId,
        storeId: transfer.fromWarehouse.storeId,
        skuIds,
        operation: "transfer",
        lock: "share",
      });
      const products = await assertPhysicalForLines(
        tx,
        transfer.fromWarehouse.store.organizationId,
        skuIds,
        transfer.fromWarehouse.status,
        "decrease",
      );
      assertLineQuantitiesForProductModes(
        transfer.lines.map((l) => ({
          skuId: l.skuId,
          quantity: dec(l.quantityRequested),
        })),
        products,
        "Transfer quantity",
      );

      for (const line of sortLinesForLocking(transfer.lines)) {
        const qty = dec(line.quantityRequested);

        const available = await availableQty(
          tx,
          transfer.fromWarehouseId,
          line.skuId,
        );
        if (available < qty) {
          fail(
            "INSUFFICIENT_STOCK",
            `Insufficient available stock to ship (need ${qty}, available ${available}).`,
          );
        }

        await applyStockChange(tx, {
          warehouseId: transfer.fromWarehouseId,
          skuId: line.skuId,
          movementType: "TRANSFER_OUT",
          quantityDelta: -qty,
          notes: transfer.notes,
          referenceType: REF_TYPE,
          referenceId: transfer.id,
          createdById: actor.id,
        });

        await tx.stockTransferLine.update({
          where: { id: line.id },
          data: { quantityShipped: new Prisma.Decimal(qty) },
        });
      }

      await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: "IN_TRANSIT",
          shippedAt: new Date(),
          shippedById: actor.id,
        },
      });

      return { transferId, status: "IN_TRANSIT" as const };
    });

    return { ok: true, ...result };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Receive: TRANSFER_IN at destination (opening required), status COMPLETED.
 */
export async function receiveTransfer(
  actor: PolicyUser,
  transferId: string,
): Promise<TransferCommandResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockStockTransfer(tx, transferId);
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        include: {
          lines: true,
          fromWarehouse: {
            select: {
              id: true,
              storeId: true,
              status: true,
              name: true,
              store: { select: { organizationId: true } },
            },
          },
          toWarehouse: {
            select: {
              id: true,
              storeId: true,
              status: true,
              name: true,
              store: { select: { organizationId: true } },
            },
          },
        },
      });
      if (!transfer) {
        fail("TRANSFER_NOT_FOUND", "Transfer not found.");
      }
      if (
        !(await canInStore(actor, "stock.write", transfer.toWarehouse.storeId))
      ) {
        fail("TRANSFER_NOT_FOUND", "Transfer not found.");
      }
      if (transfer.status !== "IN_TRANSIT") {
        fail(
          "TRANSFER_INVALID_STATUS",
          "Only in-transit transfers can be received.",
        );
      }

      assertWarehouseActive(transfer.toWarehouse, "Destination");
      const products = await assertPhysicalForLines(
        tx,
        transfer.toWarehouse.store.organizationId,
        transfer.lines.map((l) => l.skuId),
        transfer.toWarehouse.status,
        "increase",
      );

      for (const line of sortLinesForLocking(transfer.lines)) {
        const qty = line.quantityShipped
          ? dec(line.quantityShipped)
          : dec(line.quantityRequested);
        if (!isPositiveQuantity(qty)) {
          fail("INVALID_QUANTITY", "Shipped quantity is invalid.");
        }
        const product = products.get(line.skuId)!;
        assertQuantityForProductMode(
          qty,
          product.quantityMode,
          "Transfer quantity",
        );

        await assertOpeningExists(tx, transfer.toWarehouseId, line.skuId);

        await applyStockChange(tx, {
          warehouseId: transfer.toWarehouseId,
          skuId: line.skuId,
          movementType: "TRANSFER_IN",
          quantityDelta: qty,
          notes: transfer.notes,
          referenceType: REF_TYPE,
          referenceId: transfer.id,
          createdById: actor.id,
        });
      }

      await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: "COMPLETED",
          receivedAt: new Date(),
          receivedById: actor.id,
        },
      });

      return { transferId, status: "COMPLETED" as const };
    });

    return { ok: true, ...result };
  } catch (e) {
    return toErr(e);
  }
}

/**
 * Cancel draft (no stock) or in-transit (restock source via TRANSFER_IN).
 */
export async function cancelTransfer(
  actor: PolicyUser,
  transferId: string,
  input: CancelTransferBody = {},
): Promise<TransferCommandResult> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockStockTransfer(tx, transferId);
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        include: {
          lines: true,
          fromWarehouse: {
            select: {
              id: true,
              storeId: true,
              status: true,
              name: true,
              store: { select: { organizationId: true } },
            },
          },
        },
      });
      if (!transfer) {
        fail("TRANSFER_NOT_FOUND", "Transfer not found.");
      }
      if (
        !(await canInStore(
          actor,
          "stock.write",
          transfer.fromWarehouse.storeId,
        ))
      ) {
        fail("TRANSFER_NOT_FOUND", "Transfer not found.");
      }
      if (transfer.status !== "DRAFT" && transfer.status !== "IN_TRANSIT") {
        fail(
          "TRANSFER_INVALID_STATUS",
          "Completed or already cancelled transfers cannot be cancelled.",
        );
      }

      if (transfer.status === "IN_TRANSIT") {
        assertWarehouseActive(transfer.fromWarehouse, "Source");
        const products = await assertPhysicalForLines(
          tx,
          transfer.fromWarehouse.store.organizationId,
          transfer.lines.map((l) => l.skuId),
          transfer.fromWarehouse.status,
          "increase",
        );
        for (const line of sortLinesForLocking(transfer.lines)) {
          const qty = line.quantityShipped
            ? dec(line.quantityShipped)
            : dec(line.quantityRequested);
          if (!isPositiveQuantity(qty)) {
            fail("INVALID_QUANTITY", "Shipped quantity is invalid.");
          }
          const product = products.get(line.skuId)!;
          assertQuantityForProductMode(
            qty,
            product.quantityMode,
            "Transfer quantity",
          );
          await applyStockChange(tx, {
            warehouseId: transfer.fromWarehouseId,
            skuId: line.skuId,
            movementType: "TRANSFER_IN",
            quantityDelta: qty,
            notes: input.reason
              ? `Cancel transfer: ${input.reason}`
              : "Cancel in-transit transfer — restock source",
            referenceType: REF_TYPE,
            referenceId: transfer.id,
            createdById: actor.id,
          });
        }
      }

      await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledById: actor.id,
          cancelReason: input.reason ?? null,
        },
      });

      return { transferId, status: "CANCELLED" as const };
    });

    return { ok: true, ...result };
  } catch (e) {
    return toErr(e);
  }
}
