/**
 * DB smoke: sales order reserve → fulfill / cancel against local Postgres.
 * Run: npm run test -- server/orders/order-lifecycle.integration.test.ts
 *
 * Skips automatically when DATABASE_URL is missing or DB unreachable.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  cancelOrder,
  confirmOrder,
  createOrder,
  fulfillOrder,
} from "@/server/orders/order-commands";
import { createCustomer } from "@/server/customers/customer-service";
import { listOrders, getOrderDetail } from "@/server/orders/order-queries";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

process.env.DATABASE_URL ??= databaseUrl;
process.env.DIRECT_URL ??= databaseUrl;

const prisma = new PrismaClient();
const actor = { id: "", role: "admin" as const };

let storeId = "";
let warehouseId = "";
let skuId = "";
let customerId = "";
let skip = false;

async function balance(warehouseId: string, skuId: string) {
  const row = await prisma.inventoryBalance.findUnique({
    where: { warehouseId_skuId: { warehouseId, skuId } },
  });
  return {
    onHand: row ? Number(row.quantityOnHand) : 0,
    reserved: row ? Number(row.quantityReserved) : 0,
    available: row
      ? Number(row.quantityOnHand) - Number(row.quantityReserved)
      : 0,
  };
}

describe("order lifecycle (integration)", () => {
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      skip = true;
      return;
    }

    if (typeof prisma.salesOrder?.count !== "function") {
      skip = true;
      return;
    }

    const admin = await prisma.user.findFirst({
      where: { email: "admin@bkg.local" },
      select: { id: true },
    });
    const store = await prisma.store.findFirst({
      where: { code: "DEMO-01" },
      select: { id: true },
    });
    const warehouse = store
      ? await prisma.warehouse.findFirst({
          where: { storeId: store.id, code: "MAIN", status: "active" },
          select: { id: true },
        })
      : null;
    const sku = await prisma.sku.findFirst({
      where: { code: "PRD-DEMO-HEADPHONES" },
      select: { id: true },
    });

    if (!admin || !store || !warehouse || !sku) {
      skip = true;
      return;
    }

    actor.id = admin.id;
    storeId = store.id;
    warehouseId = warehouse.id;
    skuId = sku.id;

    const opening = await prisma.stockMovement.findFirst({
      where: {
        warehouseId,
        skuId,
        movementType: "OPENING_STOCK",
      },
    });
    if (!opening) {
      skip = true;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lists orders without throwing", async () => {
    if (skip) return;
    const result = await listOrders(actor, storeId, { page: 1, pageSize: 25 });
    expect(result.ok).toBe(true);
  });

  it("creates customer then draft → confirm → fulfill with reserve math", async () => {
    if (skip) return;

    const customer = await createCustomer(actor, storeId, {
      name: `Smoke Buyer ${Date.now()}`,
      email: `smoke-${Date.now()}@example.com`,
    });
    expect(customer.ok).toBe(true);
    if (!customer.ok) return;
    customerId = customer.customer.id;

    const before = await balance(warehouseId, skuId);
    const qty = 2;
    if (before.available < qty) {
      // Not enough stock in demo — skip rather than fail the suite
      return;
    }

    const created = await createOrder(actor, storeId, {
      warehouseId,
      customerId,
      lines: [{ skuId, quantity: qty, unitPrice: 199.5 }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const detailDraft = await getOrderDetail(actor, storeId, created.orderId);
    expect(detailDraft.ok).toBe(true);
    if (detailDraft.ok) {
      expect(detailDraft.order.status).toBe("DRAFT");
      expect(detailDraft.order.subtotal).toBeCloseTo(qty * 199.5);
    }

    const confirmed = await confirmOrder(actor, created.orderId);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const afterConfirm = await balance(warehouseId, skuId);
    expect(afterConfirm.reserved).toBe(before.reserved + qty);
    expect(afterConfirm.available).toBe(before.available - qty);
    expect(afterConfirm.onHand).toBe(before.onHand);

    const fulfilled = await fulfillOrder(actor, created.orderId);
    expect(fulfilled.ok).toBe(true);
    if (!fulfilled.ok) return;

    const afterFulfill = await balance(warehouseId, skuId);
    expect(afterFulfill.onHand).toBe(before.onHand - qty);
    expect(afterFulfill.reserved).toBe(before.reserved);
    expect(afterFulfill.available).toBe(before.available - qty);

    const sale = await prisma.stockMovement.findFirst({
      where: {
        warehouseId,
        skuId,
        movementType: "SALE",
        referenceType: "sales_order",
        referenceId: created.orderId,
      },
    });
    expect(sale).toBeTruthy();
    expect(Number(sale!.quantityDelta)).toBe(-qty);
  });

  it("confirm then cancel releases reserved stock", async () => {
    if (skip) return;

    const before = await balance(warehouseId, skuId);
    const qty = 1;
    if (before.available < qty) return;

    const created = await createOrder(actor, storeId, {
      warehouseId,
      lines: [{ skuId, quantity: qty, unitPrice: 10 }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const confirmed = await confirmOrder(actor, created.orderId);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const mid = await balance(warehouseId, skuId);
    expect(mid.reserved).toBe(before.reserved + qty);

    const cancelled = await cancelOrder(actor, created.orderId, {
      reason: "integration smoke cancel",
    });
    expect(cancelled.ok).toBe(true);
    if (!cancelled.ok) return;

    const after = await balance(warehouseId, skuId);
    expect(after.reserved).toBe(before.reserved);
    expect(after.onHand).toBe(before.onHand);
    expect(after.available).toBe(before.available);

    const sale = await prisma.stockMovement.findFirst({
      where: {
        referenceType: "sales_order",
        referenceId: created.orderId,
        movementType: "SALE",
      },
    });
    expect(sale).toBeNull();
  });

  it("rejects confirm when available stock is insufficient", async () => {
    if (skip) return;

    const before = await balance(warehouseId, skuId);
    const qty = before.available + 50;

    const created = await createOrder(actor, storeId, {
      warehouseId,
      lines: [{ skuId, quantity: qty, unitPrice: 1 }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const confirmed = await confirmOrder(actor, created.orderId);
    expect(confirmed.ok).toBe(false);
    if (!confirmed.ok) {
      expect(confirmed.code).toBe("INSUFFICIENT_STOCK");
    }

    const after = await balance(warehouseId, skuId);
    expect(after.reserved).toBe(before.reserved);
    expect(after.onHand).toBe(before.onHand);

    await cancelOrder(actor, created.orderId);
  });
});
