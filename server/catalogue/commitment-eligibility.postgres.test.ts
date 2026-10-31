/**
 * Commitment gate vs physical gate (T3.1–T3.6) against real Postgres:
 * the gate matrix, D-1 (committed work completes after the product leaves
 * active), D-2 (non-stocked sale/purchase without inventory), and the
 * SKU share lock ordering. Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ProductType } from "@prisma/client";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import {
  evaluateCommitment,
  type CommitmentOperation,
} from "@/server/catalogue/commitment-eligibility";
import { lockSkusForUpdate } from "@/server/catalogue/sku-lock";
import {
  adjustStock,
  initializeOpeningStock,
  receiveStock,
} from "@/server/inventory/inventory-commands";
import {
  cancelOrder,
  confirmOrder,
  createOrder,
  fulfillOrder,
} from "@/server/orders/order-commands";
import {
  createPurchaseOrder,
  orderPurchaseOrder,
  receivePurchaseOrder,
} from "@/server/purchasing/purchase-order-commands";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-gates-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setupStore() {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "Gate Test" },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  const org = await prisma.organization.create({
    data: {
      name: `${tag}-org-${seq++}`,
      subscription: { create: { plan: "free", status: "active" } },
    },
    select: { id: true },
  });
  createdOrgIds.push(org.id);
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role: "OWNER" },
  });
  const store = await prisma.store.create({
    data: {
      organizationId: org.id,
      name: `${tag}-store-${seq++}`,
      createdById: user.id,
      members: { create: { userId: user.id, memberRole: "owner" } },
      warehouses: { create: [{ organizationId: org.id, name: "Main", type: "main" }] },
    },
    select: { id: true, warehouses: { select: { id: true } } },
  });
  const supplier = await prisma.supplier.create({
    data: { storeId: store.id, name: `${tag}-sup-${seq++}` },
    select: { id: true },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: store.warehouses[0]!.id,
    supplierId: supplier.id,
  };
}

type Store = Awaited<ReturnType<typeof setupStore>>;

async function addProduct(
  s: Store,
  opts: {
    type?: ProductType;
    status?: "draft" | "active" | "discontinued";
    isSellable?: boolean;
    isPurchasable?: boolean;
    psc?: { enabled?: boolean; salesEnabled?: boolean; purchasingEnabled?: boolean } | null;
  } = {},
) {
  const type = opts.type ?? "stocked";
  const product = await prisma.product.create({
    data: {
      organizationId: s.organizationId,
      name: `${tag}-product-${seq++}`,
      type,
      isStockable: type === "stocked",
      status: opts.status ?? "active",
      isSellable: opts.isSellable ?? true,
      isPurchasable: opts.isPurchasable ?? true,
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
      ...(opts.psc === null
        ? {}
        : { storeConfigs: { create: { storeId: s.storeId, ...(opts.psc ?? {}) } } }),
    },
    select: { id: true, sku: { select: { id: true } } },
  });
  return { productId: product.id, skuId: product.sku!.id };
}

function actorOf(s: Store) {
  return { id: s.userId, role: "user" as const };
}

async function balance(s: Store, skuId: string) {
  return prisma.inventoryBalance.findUnique({
    where: { warehouseId_skuId: { warehouseId: s.warehouseId, skuId } },
    select: { quantityOnHand: true, quantityReserved: true },
  });
}

async function setStatus(productId: string, status: "active" | "discontinued" | "archived") {
  await prisma.product.update({ where: { id: productId }, data: { status } });
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "StockTransferLine" LIMIT 1`;
  } catch {
    dbUnavailable = true;
  }
}, 15_000);

afterAll(async () => {
  if (dbUnavailable || createdOrgIds.length === 0) return;
  const inOrgs = { in: createdOrgIds };
  const inStores = { store: { organizationId: inOrgs } };
  await prisma.purchaseReceipt.deleteMany({ where: { purchaseOrder: inStores } });
  await prisma.purchaseOrder.deleteMany({ where: inStores });
  await prisma.supplier.deleteMany({ where: inStores });
  await prisma.salesOrder.deleteMany({ where: inStores });
  await prisma.stockMovement.deleteMany({ where: { warehouse: inStores } });
  await prisma.inventoryBalance.deleteMany({ where: { warehouse: inStores } });
  await prisma.productStoreConfiguration.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.warehouse.deleteMany({ where: inStores });
  await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organization.deleteMany({ where: { id: inOrgs } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}, 30_000);

describe("commitment gate matrix (Postgres)", () => {
  type Case = [string, Parameters<typeof addProduct>[1], CommitmentOperation, string | null];
  const cases: Case[] = [
    ["active stocked sale", {}, "sale", null],
    ["discontinued sale", { status: "discontinued" }, "sale", "PRODUCT_STATUS_BLOCKED"],
    ["draft purchase", { status: "draft" }, "purchase", "PRODUCT_STATUS_BLOCKED"],
    ["not sellable", { isSellable: false }, "sale", "NOT_SELLABLE"],
    ["not purchasable", { isPurchasable: false }, "purchase", "NOT_PURCHASABLE"],
    ["no store configuration", { psc: null }, "sale", "STORE_NOT_ENABLED"],
    ["store configuration disabled", { psc: { enabled: false } }, "stock_in", "STORE_NOT_ENABLED"],
    ["sales disabled in store", { psc: { salesEnabled: false } }, "sale", "STORE_SALES_DISABLED"],
    ["sales disabled does not block purchase", { psc: { salesEnabled: false } }, "purchase", null],
    [
      "purchasing disabled in store",
      { psc: { purchasingEnabled: false } },
      "purchase",
      "STORE_PURCHASING_DISABLED",
    ],
    ["non-stocked sale (D-2)", { type: "non_stocked" }, "sale", null],
    ["non-stocked purchase (D-2)", { type: "non_stocked" }, "purchase", null],
    ["non-stocked transfer", { type: "non_stocked" }, "transfer", "NOT_STOCKED"],
    ["non-stocked stock in", { type: "non_stocked" }, "stock_in", "NOT_STOCKED"],
  ];

  for (const [label, opts, operation, expected] of cases) {
    it(`${label} → ${expected ?? "allowed"}`, async ({ skip }) => {
      if (dbUnavailable) skip();
      const s = await setupStore();
      const p = await addProduct(s, opts);
      const result = await evaluateCommitment(prisma, {
        organizationId: s.organizationId,
        storeId: s.storeId,
        skuIds: [p.skuId],
        operation,
      });
      if (expected === null) expect(result.ok).toBe(true);
      else expect(result).toMatchObject({ ok: false, code: expected });
    });
  }

  it("a SKU from another organization is not found", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await setupStore();
    const b = await setupStore();
    const foreign = await addProduct(b);
    const result = await evaluateCommitment(prisma, {
      organizationId: a.organizationId,
      storeId: a.storeId,
      skuIds: [foreign.skuId],
      operation: "sale",
    });
    expect(result).toMatchObject({ ok: false, code: "SKU_NOT_FOUND" });
  });
});

describe("D-1: committed work completes after the product leaves active (Postgres)", () => {
  it("discontinued: no new sale or receipt; confirmed order fulfils; write-off allowed", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    const actor = actorOf(s);

    expect(
      (await initializeOpeningStock(actor, { warehouseId: s.warehouseId, skuId: p.skuId, quantity: 10 })).ok,
    ).toBe(true);
    const created = await createOrder(actor, s.storeId, {
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantity: 4, unitPrice: 2 }],
    });
    if (!created.ok) throw new Error(created.error);
    const draft = await createOrder(actor, s.storeId, {
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantity: 1, unitPrice: 2 }],
    });
    if (!draft.ok) throw new Error(draft.error);
    expect((await confirmOrder(actor, created.orderId)).ok).toBe(true);

    await setStatus(p.productId, "discontinued");

    expect(
      await createOrder(actor, s.storeId, {
        warehouseId: s.warehouseId,
        lines: [{ skuId: p.skuId, quantity: 1, unitPrice: 2 }],
      }),
    ).toMatchObject({ ok: false, status: 409, code: "PRODUCT_STATUS_BLOCKED" });
    expect(await confirmOrder(actor, draft.orderId)).toMatchObject({
      ok: false,
      code: "PRODUCT_STATUS_BLOCKED",
    });
    expect((await cancelOrder(actor, draft.orderId)).ok).toBe(true);
    expect(
      await receiveStock(actor, { warehouseId: s.warehouseId, skuId: p.skuId, quantity: 1 }),
    ).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });

    expect(await fulfillOrder(actor, created.orderId)).toMatchObject({
      ok: true,
      status: "FULFILLED",
    });
    const writeOff = await adjustStock(actor, {
      warehouseId: s.warehouseId,
      skuId: p.skuId,
      mode: "delta",
      quantityDelta: -2,
      reasonCode: "DAMAGE",
    });
    expect(writeOff.ok).toBe(true);

    const bal = await balance(s, p.skuId);
    expect(Number(bal!.quantityOnHand)).toBe(4);
    expect(Number(bal!.quantityReserved)).toBe(0);
  }, 30_000);

  it("an ORDERED purchase order still receives after discontinue; ordering a draft is blocked", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    const actor = actorOf(s);
    await initializeOpeningStock(actor, { warehouseId: s.warehouseId, skuId: p.skuId, quantity: 1 });

    const ordered = await createPurchaseOrder(actor, s.storeId, {
      supplierId: s.supplierId,
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantityOrdered: 3, unitCost: 1 }],
    });
    const draft = await createPurchaseOrder(actor, s.storeId, {
      supplierId: s.supplierId,
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantityOrdered: 3, unitCost: 1 }],
    });
    if (!ordered.ok || !draft.ok) throw new Error("PO setup failed");
    expect((await orderPurchaseOrder(actor, ordered.purchaseOrderId)).ok).toBe(true);

    await setStatus(p.productId, "discontinued");

    expect(await orderPurchaseOrder(actor, draft.purchaseOrderId)).toMatchObject({
      ok: false,
      code: "PRODUCT_STATUS_BLOCKED",
    });
    const line = await prisma.purchaseOrderLine.findFirstOrThrow({
      where: { purchaseOrderId: ordered.purchaseOrderId },
    });
    expect(
      await receivePurchaseOrder(actor, ordered.purchaseOrderId, {
        lines: [{ purchaseOrderLineId: line.id, quantityReceived: 3 }],
      }),
    ).toMatchObject({ ok: true, status: "RECEIVED" });
    expect(Number((await balance(s, p.skuId))!.quantityOnHand)).toBe(4);
  }, 30_000);
});

describe("D-2: non-stocked sale and purchase create no inventory (Postgres)", () => {
  it("sale: create → confirm → fulfil with no balance, reservation or movement", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    const actor = actorOf(s);

    const created = await createOrder(actor, s.storeId, {
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantity: 2, unitPrice: 5 }],
    });
    if (!created.ok) throw new Error(created.error);
    expect((await confirmOrder(actor, created.orderId)).ok).toBe(true);
    expect(await fulfillOrder(actor, created.orderId)).toMatchObject({
      ok: true,
      status: "FULFILLED",
    });
    expect(await balance(s, p.skuId)).toBeNull();
    expect(await prisma.stockMovement.count({ where: { skuId: p.skuId } })).toBe(0);
  }, 30_000);

  it("confirmed mixed order cancels releasing only the stocked reservation", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const stocked = await addProduct(s);
    const service = await addProduct(s, { type: "non_stocked" });
    const actor = actorOf(s);
    await initializeOpeningStock(actor, { warehouseId: s.warehouseId, skuId: stocked.skuId, quantity: 5 });

    const created = await createOrder(actor, s.storeId, {
      warehouseId: s.warehouseId,
      lines: [
        { skuId: stocked.skuId, quantity: 3, unitPrice: 1 },
        { skuId: service.skuId, quantity: 1, unitPrice: 1 },
      ],
    });
    if (!created.ok) throw new Error(created.error);
    expect((await confirmOrder(actor, created.orderId)).ok).toBe(true);
    expect(Number((await balance(s, stocked.skuId))!.quantityReserved)).toBe(3);

    expect((await cancelOrder(actor, created.orderId)).ok).toBe(true);
    expect(Number((await balance(s, stocked.skuId))!.quantityReserved)).toBe(0);
    expect(await balance(s, service.skuId)).toBeNull();
  }, 30_000);

  it("purchase: receive records the receipt line with no movement", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    const actor = actorOf(s);

    const po = await createPurchaseOrder(actor, s.storeId, {
      supplierId: s.supplierId,
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantityOrdered: 2, unitCost: 3 }],
    });
    if (!po.ok) throw new Error(po.error);
    expect((await orderPurchaseOrder(actor, po.purchaseOrderId)).ok).toBe(true);
    const line = await prisma.purchaseOrderLine.findFirstOrThrow({
      where: { purchaseOrderId: po.purchaseOrderId },
    });
    expect(
      await receivePurchaseOrder(actor, po.purchaseOrderId, {
        lines: [{ purchaseOrderLineId: line.id, quantityReceived: 2 }],
      }),
    ).toMatchObject({ ok: true, status: "RECEIVED" });
    expect(
      await prisma.purchaseReceiptLine.count({ where: { purchaseOrderLineId: line.id } }),
    ).toBe(1);
    expect(await balance(s, p.skuId)).toBeNull();
    expect(await prisma.stockMovement.count({ where: { skuId: p.skuId } })).toBe(0);
  }, 30_000);

  it("non-stocked products cannot receive opening stock", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    expect(
      await initializeOpeningStock(actorOf(s), {
        warehouseId: s.warehouseId,
        skuId: p.skuId,
        quantity: 1,
      }),
    ).toMatchObject({ ok: false, code: "NOT_STOCKED" });
  });
});

describe("SKU share lock ordering (Postgres)", () => {
  it("confirm waits for an in-flight status change holding the SKU lock, then sees it", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    const actor = actorOf(s);
    await initializeOpeningStock(actor, { warehouseId: s.warehouseId, skuId: p.skuId, quantity: 5 });
    const created = await createOrder(actor, s.storeId, {
      warehouseId: s.warehouseId,
      lines: [{ skuId: p.skuId, quantity: 1, unitPrice: 1 }],
    });
    if (!created.ok) throw new Error(created.error);

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let markLocked!: () => void;
    const locked = new Promise<void>((r) => (markLocked = r));

    const lifecycle = prisma.$transaction(
      async (tx) => {
        await lockSkusForUpdate(tx, [p.skuId]);
        await tx.product.update({ where: { id: p.productId }, data: { status: "discontinued" } });
        markLocked();
        await gate;
      },
      { timeout: 20_000 },
    );
    await locked;

    let settled = false;
    const confirm = confirmOrder(actor, created.orderId).finally(() => {
      settled = true;
    });
    await sleep(500);
    expect(settled).toBe(false);

    release();
    await lifecycle;
    expect(await confirm).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(Number((await balance(s, p.skuId))!.quantityReserved)).toBe(0);
  }, 30_000);
});
