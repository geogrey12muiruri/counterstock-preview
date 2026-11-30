import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import { isPositiveQuantity, lineAmount } from "@/lib/quantity";
import type { PosCheckoutBody } from "@/lib/validations/pos";
import {
  assertCommitmentAllowed,
  loadSkuProductState,
  productLineSnapshotFields,
} from "@/server/catalogue/commitment-eligibility";
import { assertQuantityForProductMode } from "@/server/catalogue/quantity-policy";
import { prisma } from "@/server/db/client";
import { assertPhysicalMutationAllowed } from "@/server/inventory/inventory-commands";
import {
  fail,
  InventoryError,
  type InventoryErrorCode,
} from "@/server/inventory/inventory-errors";
import {
  consumeReservedStock,
  reserveQuantity,
  sortLinesForLocking,
} from "@/server/inventory/reserve-stock";
import { assertPosDiscountAllowed } from "@/server/pos/pos-discount-policy";
import { hashPosCheckoutPayload } from "@/server/pos/pos-idempotency";
import { canInStore } from "@/server/tenancy/store-access";

const REF_TYPE = "sales_order";

export type PosCheckoutLineResult = {
  skuId: string;
  skuCode: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  unitLabel: string | null;
};

export type PosCheckoutOk = {
  ok: true;
  orderId: string;
  receiptNumber: string;
  status: "FULFILLED";
  subtotal: number;
  discountAmount: number;
  grandTotal: number;
  amountTendered: number;
  changeDue: number;
  paymentMethod: string;
  paymentReference: string | null;
  customerId: string | null;
  customerName: string | null;
  lines: PosCheckoutLineResult[];
  fulfilledAt: string;
  replayed: boolean;
};

export type PosCheckoutErr = {
  ok: false;
  status: number;
  code: InventoryErrorCode;
  error: string;
};

export type PosCheckoutResult = PosCheckoutOk | PosCheckoutErr;

type ResolvedLine = { skuId: string; quantity: number; unitPrice: number };

function toErr(e: unknown): PosCheckoutErr {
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

function roundMoney(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function isUniqueIdempotencyViolation(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError &&
    e.code === "P2002" &&
    Array.isArray(e.meta?.target) &&
    (e.meta.target as string[]).some(
      (t) => t === "idempotencyKey" || t.includes("idempotencyKey"),
    )
  );
}

type RawPosLine = { skuId: string; quantity: number };

function normalizeLines(lines: PosCheckoutBody["lines"]): RawPosLine[] {
  if (lines.length === 0) {
    fail("ORDER_EMPTY", "Add at least one order line.");
  }
  const seen = new Set<string>();
  const out: RawPosLine[] = [];
  for (const line of lines) {
    if (seen.has(line.skuId)) {
      fail("ORDER_DUPLICATE_SKU", "Each SKU may appear only once on a sale.");
    }
    seen.add(line.skuId);
    if (!isPositiveQuantity(line.quantity)) {
      fail(
        "INVALID_QUANTITY",
        "Line quantities must be greater than zero with at most 4 decimal places.",
      );
    }
    out.push({ skuId: line.skuId, quantity: line.quantity });
  }
  return out;
}

function settlePayment(
  paymentMethod: PosCheckoutBody["paymentMethod"],
  grandTotal: number,
  amountTendered: number | undefined,
): { amountTendered: number; changeDue: number } {
  if (paymentMethod === "CASH") {
    if (amountTendered === undefined) {
      fail("PAYMENT_INVALID", "Enter the cash amount tendered.");
    }
    if (amountTendered < grandTotal) {
      fail(
        "PAYMENT_INVALID",
        `Amount tendered (${amountTendered}) is less than total (${grandTotal}).`,
      );
    }
    return {
      amountTendered: roundMoney(amountTendered),
      changeDue: roundMoney(amountTendered - grandTotal),
    };
  }

  // Non-cash (CARD / MOBILE_MONEY): tender equals sale total; never produce cash change.
  // Over-tender is rejected explicitly — do not silently rewrite the client amount.
  const tendered =
    amountTendered === undefined ? grandTotal : roundMoney(amountTendered);
  if (tendered < grandTotal) {
    fail(
      "PAYMENT_INVALID",
      `Amount tendered (${tendered}) is less than total (${grandTotal}).`,
    );
  }
  if (tendered > grandTotal) {
    fail(
      "PAYMENT_INVALID",
      "Card and mobile-money payments must equal the sale total; cash change does not apply.",
    );
  }
  return {
    amountTendered: grandTotal,
    changeDue: 0,
  };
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
      "Set opening stock for this warehouse and SKU before selling.",
    );
  }
}

async function assertCustomerForStore(
  tx: Prisma.TransactionClient,
  customerId: string | null | undefined,
  storeId: string,
): Promise<string | null> {
  if (!customerId) return null;
  const customer = await tx.customer.findUnique({
    where: { id: customerId },
    select: { id: true, storeId: true, status: true },
  });
  if (!customer || customer.storeId !== storeId) {
    fail("CUSTOMER_NOT_FOUND", "Customer not found in this store.");
  }
  if (customer.status !== "active") {
    fail("CUSTOMER_INACTIVE", "Customer is archived.");
  }
  return customer.id;
}

async function resolveWarehouse(
  tx: Prisma.TransactionClient,
  storeId: string,
  warehouseId: string | undefined,
) {
  if (warehouseId) {
    const warehouse = await tx.warehouse.findUnique({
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
    if (warehouse.storeId !== storeId) {
      fail(
        "WAREHOUSE_STORE_MISMATCH",
        "Warehouse does not belong to the active store.",
      );
    }
    if (warehouse.status !== "active") {
      fail("WAREHOUSE_INACTIVE", `Warehouse "${warehouse.name}" is inactive.`);
    }
    return warehouse;
  }

  const warehouse = await tx.warehouse.findFirst({
    where: { storeId, status: "active" },
    select: {
      id: true,
      storeId: true,
      status: true,
      name: true,
      store: { select: { organizationId: true } },
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  if (!warehouse) {
    fail("WAREHOUSE_NOT_FOUND", "No active warehouse for this store.");
  }
  return warehouse;
}

async function allocateReceiptNumber(
  tx: Prisma.TransactionClient,
  storeId: string,
  now: Date,
): Promise<string> {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const prefix = `POS-${y}${m}${d}-`;

  await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;

  const last = await tx.salesOrder.findFirst({
    where: {
      storeId,
      channel: "POS",
      receiptNumber: { startsWith: prefix },
    },
    orderBy: { receiptNumber: "desc" },
    select: { receiptNumber: true },
  });

  let seq = 1;
  if (last?.receiptNumber) {
    const raw = last.receiptNumber.slice(prefix.length);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 1) seq = parsed + 1;
  }

  return `${prefix}${String(seq).padStart(4, "0")}`;
}

/**
 * Authoritative POS prices: StoreSkuSellPrice for the authenticated store only.
 * Client-supplied unit prices are not accepted (BD-2 unresolved — no override path).
 */
async function resolveAuthoritativeLinePrices(
  tx: Prisma.TransactionClient,
  storeId: string,
  lines: RawPosLine[],
): Promise<ResolvedLine[]> {
  const resolved: ResolvedLine[] = [];
  for (const line of lines) {
    const price = await tx.storeSkuSellPrice.findUnique({
      where: { storeId_skuId: { storeId, skuId: line.skuId } },
      select: { unitPrice: true, storeId: true, skuId: true },
    });
    if (!price || price.storeId !== storeId || price.skuId !== line.skuId) {
      fail(
        "PRICE_REQUIRED",
        "Set a store sell price for each line before till checkout.",
      );
    }
    resolved.push({
      skuId: line.skuId,
      quantity: line.quantity,
      unitPrice: roundMoney(dec(price.unitPrice)),
    });
  }
  return resolved;
}

type StoredPosSale = {
  id: string;
  receiptNumber: string | null;
  discountAmount: Prisma.Decimal;
  amountTendered: Prisma.Decimal | null;
  changeDue: Prisma.Decimal | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  customerId: string | null;
  fulfilledAt: Date | null;
  idempotencyPayloadHash: string | null;
  customer: { name: string } | null;
  lines: Array<{
    skuId: string;
    quantity: Prisma.Decimal;
    unitPrice: Prisma.Decimal;
    sku: {
      code: string;
      product: { name: string; unitLabel: string | null };
    };
  }>;
};

const posSaleSelect = {
  id: true,
  receiptNumber: true,
  discountAmount: true,
  amountTendered: true,
  changeDue: true,
  paymentMethod: true,
  paymentReference: true,
  customerId: true,
  fulfilledAt: true,
  idempotencyPayloadHash: true,
  customer: { select: { name: true } },
  lines: {
    select: {
      skuId: true,
      quantity: true,
      unitPrice: true,
      sku: {
        select: {
          code: true,
          product: { select: { name: true, unitLabel: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
} satisfies Prisma.SalesOrderSelect;

function okFromStoredSale(
  row: StoredPosSale,
  replayed: boolean,
): PosCheckoutOk {
  if (!row.receiptNumber || !row.paymentMethod) {
    fail("ORDER_INVALID_STATUS", "POS sale is missing receipt or payment data.");
  }
  const lines: PosCheckoutLineResult[] = row.lines.map((line) => {
    const quantity = dec(line.quantity);
    const unitPrice = dec(line.unitPrice);
    return {
      skuId: line.skuId,
      skuCode: line.sku.code,
      productName: line.sku.product.name,
      quantity,
      unitPrice,
      lineTotal: lineAmount(quantity, unitPrice),
      unitLabel: line.sku.product.unitLabel,
    };
  });
  const subtotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  const discountAmount = roundMoney(dec(row.discountAmount));
  const grandTotal = roundMoney(subtotal - discountAmount);
  return {
    ok: true,
    orderId: row.id,
    receiptNumber: row.receiptNumber,
    status: "FULFILLED",
    subtotal,
    discountAmount,
    grandTotal,
    amountTendered: roundMoney(dec(row.amountTendered ?? 0)),
    changeDue: roundMoney(dec(row.changeDue ?? 0)),
    paymentMethod: row.paymentMethod,
    paymentReference: row.paymentReference,
    customerId: row.customerId,
    customerName: row.customer?.name ?? null,
    lines,
    fulfilledAt: (row.fulfilledAt ?? new Date()).toISOString(),
    replayed,
  };
}

async function findPosSaleByIdempotencyKey(
  storeId: string,
  idempotencyKey: string,
): Promise<StoredPosSale | null> {
  return prisma.salesOrder.findFirst({
    where: {
      storeId,
      channel: "POS",
      idempotencyKey,
    },
    select: posSaleSelect,
  });
}

function replayOrConflict(
  row: StoredPosSale,
  payloadHash: string,
): PosCheckoutOk {
  if (row.idempotencyPayloadHash !== payloadHash) {
    fail(
      "IDEMPOTENCY_KEY_REUSE",
      "This checkout key was already used with a different sale payload.",
    );
  }
  return okFromStoredSale(row, true);
}

/**
 * One-shot POS checkout: create FULFILLED sales order, reserve+consume stock,
 * stamp payment fields and receipt number — all in a single transaction.
 * Idempotent on (storeId, idempotencyKey) with payload-hash binding.
 */
export async function completePosSale(
  actor: PolicyUser,
  storeId: string,
  input: PosCheckoutBody,
): Promise<PosCheckoutResult> {
  try {
    if (!(await canInStore(actor, "pos.checkout", storeId))) {
      fail("FORBIDDEN", "Forbidden");
    }

    const rawLines = normalizeLines(input.lines);
    const discountAmount = roundMoney(input.discountAmount ?? 0);
    const payloadHash = hashPosCheckoutPayload(input);
    const idempotencyKey = input.idempotencyKey;

    const existing = await findPosSaleByIdempotencyKey(storeId, idempotencyKey);
    if (existing) {
      return replayOrConflict(existing, payloadHash);
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const warehouse = await resolveWarehouse(tx, storeId, input.warehouseId);
        const organizationId = warehouse.store.organizationId;
        const customerId = await assertCustomerForStore(
          tx,
          input.customerId,
          storeId,
        );

        const lines = await resolveAuthoritativeLinePrices(
          tx,
          storeId,
          rawLines,
        );

        const types = await assertCommitmentAllowed(tx, {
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
          const product = products.get(line.skuId)!;
          assertQuantityForProductMode(
            line.quantity,
            product.quantityMode,
            `Line ${line.skuId}`,
          );
        }

        const subtotal = roundMoney(
          lines.reduce((sum, l) => sum + lineAmount(l.quantity, l.unitPrice), 0),
        );
        assertPosDiscountAllowed(discountAmount, subtotal);
        const grandTotal = roundMoney(subtotal - discountAmount);
        const payment = settlePayment(
          input.paymentMethod,
          grandTotal,
          input.amountTendered,
        );

        const now = new Date();
        const receiptNumber = await allocateReceiptNumber(tx, storeId, now);

        const order = await tx.salesOrder.create({
          data: {
            organizationId,
            storeId,
            warehouseId: warehouse.id,
            customerId,
            status: "FULFILLED",
            channel: "POS",
            paymentMethod: input.paymentMethod,
            amountTendered: new Prisma.Decimal(payment.amountTendered),
            changeDue: new Prisma.Decimal(payment.changeDue),
            discountAmount: new Prisma.Decimal(discountAmount),
            paymentReference: input.paymentReference ?? null,
            receiptNumber,
            idempotencyKey,
            idempotencyPayloadHash: payloadHash,
            notes: input.notes ?? null,
            createdById: actor.id,
            confirmedAt: now,
            confirmedById: actor.id,
            fulfilledAt: now,
            fulfilledById: actor.id,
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
          select: { id: true, lines: true },
        });

        for (const line of sortLinesForLocking(order.lines)) {
          const productType = types.get(line.skuId);
          if (productType !== "stocked") continue;

          const qty = dec(line.quantity);
          await assertOpeningExists(tx, warehouse.id, line.skuId);
          await reserveQuantity(tx, warehouse.id, line.skuId, qty);

          const product = products.get(line.skuId)!;
          assertPhysicalMutationAllowed("decrease", {
            warehouseStatus: warehouse.status,
            productStatus: product.status,
            productType: product.type,
          });

          await consumeReservedStock(tx, {
            warehouseId: warehouse.id,
            skuId: line.skuId,
            quantity: qty,
            movementType: "SALE",
            notes: input.notes ?? null,
            referenceType: REF_TYPE,
            referenceId: order.id,
            createdById: actor.id,
          });
        }

        const stored = await tx.salesOrder.findFirstOrThrow({
          where: { id: order.id, storeId },
          select: posSaleSelect,
        });
        return okFromStoredSale(stored, false);
      });

      return result;
    } catch (e) {
      // PostgreSQL aborts the failed interactive transaction; replay outside it.
      if (isUniqueIdempotencyViolation(e)) {
        const raced = await findPosSaleByIdempotencyKey(
          storeId,
          idempotencyKey,
        );
        if (!raced) {
          fail(
            "IDEMPOTENCY_KEY_REUSE",
            "Checkout key conflict; could not load the original sale.",
          );
        }
        return replayOrConflict(raced, payloadHash);
      }
      throw e;
    }
  } catch (e) {
    return toErr(e);
  }
}

/** Test helper — same hashing as checkout (stable for conflict assertions). */
export function posCheckoutPayloadHashForTests(input: PosCheckoutBody): string {
  return hashPosCheckoutPayload(input);
}
