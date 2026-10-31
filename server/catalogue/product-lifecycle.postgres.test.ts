/**
 * Product lifecycle (Phase 7 / T3.8) against real Postgres: the transition
 * matrix, activation and restore preconditions, archive readiness, the D-3
 * type-change guard, committed work after discontinue, authorization, and
 * lifecycle vs commitment / execution races serialized on the Sku row.
 * Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ProductStatus, ProductType } from "@prisma/client";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import {
  applyProductLifecycle,
  transitionProductInTx,
} from "@/server/catalogue/product-lifecycle-service";
import type { ProductLifecycleAction } from "@/server/catalogue/lifecycle";
import { updateProduct } from "@/server/catalogue/product-service";
import {
  adjustStock,
  initializeOpeningStock,
  receiveStock,
} from "@/server/inventory/inventory-commands";
import { lockInventoryBalance } from "@/server/inventory/reserve-stock";
import {
  cancelTransfer,
  createTransfer,
  receiveTransfer,
  shipTransfer,
} from "@/server/inventory/transfer-commands";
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

const tag = `vitest-lifecycle-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function newUser(label: string) {
  const user = await prisma.user.create({
    data: { email: `${tag}-${label}-${seq++}@example.test`, name: label },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function setupStore() {
  const userId = await newUser("owner");
  const org = await prisma.organization.create({
    data: {
      name: `${tag}-org-${seq++}`,
      subscription: { create: { plan: "free", status: "active" } },
    },
    select: { id: true },
  });
  createdOrgIds.push(org.id);
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId, role: "OWNER" },
  });
  const store = await prisma.store.create({
    data: {
      organizationId: org.id,
      name: `${tag}-store-${seq++}`,
      createdById: userId,
      members: { create: { userId, memberRole: "owner" } },
      warehouses: {
        create: [
          { organizationId: org.id, name: "A-Main", type: "main" },
          { organizationId: org.id, name: "B-Shop", type: "main" },
        ],
      },
    },
    select: { id: true, warehouses: { select: { id: true }, orderBy: { name: "asc" } } },
  });
  const supplier = await prisma.supplier.create({
    data: { storeId: store.id, name: `${tag}-sup-${seq++}` },
    select: { id: true },
  });
  return {
    userId,
    organizationId: org.id,
    storeId: store.id,
    main: store.warehouses[0]!.id,
    shop: store.warehouses[1]!.id,
    supplierId: supplier.id,
  };
}

type Store = Awaited<ReturnType<typeof setupStore>>;

async function addProduct(
  s: Store,
  opts: { type?: ProductType; status?: ProductStatus; categoryId?: string | null } = {},
) {
  const type = opts.type ?? "stocked";
  const product = await prisma.product.create({
    data: {
      organizationId: s.organizationId,
      name: `${tag}-product-${seq++}`,
      type,
      isStockable: type === "stocked",
      status: opts.status ?? "active",
      categoryId: opts.categoryId ?? null,
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
      storeConfigs: { create: { storeId: s.storeId } },
    },
    select: { id: true, sku: { select: { id: true } } },
  });
  return { productId: product.id, skuId: product.sku!.id };
}

type Product = Awaited<ReturnType<typeof addProduct>>;

function actorOf(s: Store) {
  return { id: s.userId, role: "user" as const };
}

function lifecycle(
  s: Store,
  p: Product,
  action: ProductLifecycleAction,
  extra: { categoryId?: string | null } = {},
) {
  return applyProductLifecycle(actorOf(s), p.productId, { storeId: s.storeId, action, ...extra });
}

async function statusOf(p: Product) {
  return (await prisma.product.findUniqueOrThrow({ where: { id: p.productId } })).status;
}

async function opening(s: Store, p: Product, quantity: number, warehouseId = s.main) {
  const r = await initializeOpeningStock(actorOf(s), { warehouseId, skuId: p.skuId, quantity });
  if (!r.ok) throw new Error(r.error);
}

async function writeOff(s: Store, p: Product, quantity: number, warehouseId = s.main) {
  const r = await adjustStock(actorOf(s), {
    warehouseId,
    skuId: p.skuId,
    mode: "delta",
    quantityDelta: -quantity,
    reasonCode: "DAMAGE",
  });
  if (!r.ok) throw new Error(r.error);
}

async function draftOrder(s: Store, p: Product, quantity = 1) {
  const r = await createOrder(actorOf(s), s.storeId, {
    warehouseId: s.main,
    lines: [{ skuId: p.skuId, quantity, unitPrice: 1 }],
  });
  if (!r.ok) throw new Error(r.error);
  return r.orderId;
}

async function confirmedOrder(s: Store, p: Product, quantity = 1) {
  const id = await draftOrder(s, p, quantity);
  const r = await confirmOrder(actorOf(s), id);
  if (!r.ok) throw new Error(r.error);
  return id;
}

async function draftPo(s: Store, p: Product, quantityOrdered = 3) {
  const r = await createPurchaseOrder(actorOf(s), s.storeId, {
    supplierId: s.supplierId,
    warehouseId: s.main,
    lines: [{ skuId: p.skuId, quantityOrdered, unitCost: 1 }],
  });
  if (!r.ok) throw new Error(r.error);
  const line = await prisma.purchaseOrderLine.findFirstOrThrow({
    where: { purchaseOrderId: r.purchaseOrderId },
  });
  return { purchaseOrderId: r.purchaseOrderId, lineId: line.id };
}

async function orderedPo(s: Store, p: Product, quantityOrdered = 3) {
  const po = await draftPo(s, p, quantityOrdered);
  const r = await orderPurchaseOrder(actorOf(s), po.purchaseOrderId);
  if (!r.ok) throw new Error(r.error);
  return po;
}

function receivePo(s: Store, po: { purchaseOrderId: string; lineId: string }, quantityReceived: number) {
  return receivePurchaseOrder(actorOf(s), po.purchaseOrderId, {
    lines: [{ purchaseOrderLineId: po.lineId, quantityReceived }],
  });
}

async function draftTransfer(s: Store, p: Product, quantity: number) {
  const r = await createTransfer(actorOf(s), {
    fromWarehouseId: s.main,
    toWarehouseId: s.shop,
    lines: [{ skuId: p.skuId, quantity }],
  });
  if (!r.ok) throw new Error(r.error);
  return r.transferId;
}

async function shippedTransfer(s: Store, p: Product, quantity: number) {
  const id = await draftTransfer(s, p, quantity);
  const r = await shipTransfer(actorOf(s), id);
  if (!r.ok) throw new Error(r.error);
  return id;
}

async function balance(s: Store, p: Product, warehouseId = s.main) {
  const b = await prisma.inventoryBalance.findUnique({
    where: { warehouseId_skuId: { warehouseId, skuId: p.skuId } },
  });
  return { onHand: Number(b?.quantityOnHand ?? 0), reserved: Number(b?.quantityReserved ?? 0) };
}

async function category(s: Store, status: "active" | "archived" = "active") {
  const c = await prisma.category.create({
    data: { organizationId: s.organizationId, name: `${tag}-cat-${seq++}`, status },
    select: { id: true },
  });
  return c.id;
}

/** Run `hold` in a transaction and keep it open (locks held) until released. */
function holdInTx(hold: (tx: Tx) => Promise<unknown>) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let markHeld!: () => void;
  const held = new Promise<void>((r) => (markHeld = r));
  const done = prisma.$transaction(
    async (tx) => {
      await hold(tx);
      markHeld();
      await gate;
    },
    { timeout: 20_000 },
  );
  return { held, release, done };
}

function lockProductRow(p: Product) {
  return (tx: Tx) => tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${p.productId} FOR UPDATE`;
}

function lockBalanceRow(warehouseId: string, p: Product) {
  return (tx: Tx) => lockInventoryBalance(tx, warehouseId, p.skuId, { ensureRow: false });
}

function track<T>(p: Promise<T>) {
  const state = { settled: false };
  const promise = p.finally(() => {
    state.settled = true;
  });
  return { promise, state };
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
  await prisma.stockTransfer.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.purchaseReceipt.deleteMany({ where: { purchaseOrder: inStores } });
  await prisma.purchaseOrder.deleteMany({ where: inStores });
  await prisma.supplier.deleteMany({ where: inStores });
  await prisma.salesOrder.deleteMany({ where: inStores });
  await prisma.stockMovement.deleteMany({ where: { warehouse: inStores } });
  await prisma.inventoryBalance.deleteMany({ where: { warehouse: inStores } });
  await prisma.productStoreConfiguration.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.category.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.warehouse.deleteMany({ where: inStores });
  await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organizationMember.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organization.deleteMany({ where: { id: inOrgs } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}, 60_000);

describe("transition matrix (Postgres)", () => {
  const statuses: ProductStatus[] = ["draft", "active", "inactive", "discontinued", "archived"];
  const actions: ProductLifecycleAction[] = ["activate", "deactivate", "discontinue", "archive", "restore"];
  const allowed: Record<string, ProductStatus> = {
    "draft:activate": "active",
    "draft:archive": "archived",
    "active:deactivate": "inactive",
    "active:discontinue": "discontinued",
    "inactive:activate": "active",
    "inactive:discontinue": "discontinued",
    "discontinued:archive": "archived",
    "archived:restore": "inactive",
  };

  it("every status × action: allowed edges apply, all others → INVALID_TRANSITION unchanged", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    for (const from of statuses) {
      for (const action of actions) {
        const p = await addProduct(s, { status: from });
        const result = await lifecycle(s, p, action);
        const expected = allowed[`${from}:${action}`];
        if (expected) {
          expect(result, `${from} ${action}`).toEqual({ ok: true, status: expected });
          expect(await statusOf(p)).toBe(expected);
        } else {
          expect(result, `${from} ${action}`).toMatchObject({
            ok: false,
            status: 400,
            code: "INVALID_TRANSITION",
          });
          expect(await statusOf(p)).toBe(from);
        }
      }
    }
  }, 60_000);

  it("activation requires a SKU with a valid code", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const noSku = await prisma.product.create({
      data: { organizationId: s.organizationId, name: `${tag}-nosku-${seq++}`, status: "draft" },
      select: { id: true },
    });
    expect(
      await applyProductLifecycle(actorOf(s), noSku.id, { storeId: s.storeId, action: "activate" }),
    ).toMatchObject({ ok: false, status: 400, code: "SKU_REQUIRED" });

    const bad = await addProduct(s, { status: "inactive" });
    await prisma.sku.update({ where: { id: bad.skuId }, data: { code: "bad code" } });
    expect(await lifecycle(s, bad, "activate")).toMatchObject({ ok: false, code: "SKU_CODE_INVALID" });
    expect(await statusOf(bad)).toBe("inactive");
  });

  it("categoryId is rejected for any action other than restore", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { status: "draft" });
    expect(await lifecycle(s, p, "activate", { categoryId: null })).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    });
    expect(await statusOf(p)).toBe("draft");
  });
});

describe("restore: archived → inactive only (Postgres)", () => {
  it("restores to inactive (never active) and keeps an active category", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const cat = await category(s);
    const p = await addProduct(s, { status: "archived", categoryId: cat });
    expect(await lifecycle(s, p, "restore")).toEqual({ ok: true, status: "inactive" });
    const row = await prisma.product.findUniqueOrThrow({ where: { id: p.productId } });
    expect(row).toMatchObject({ status: "inactive", categoryId: cat });
  });

  it("archived category: RESTORE_CATEGORY_REQUIRED; the category is never reactivated", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const archivedCat = await category(s, "archived");
    const p = await addProduct(s, { status: "archived", categoryId: archivedCat });
    expect(await lifecycle(s, p, "restore")).toMatchObject({
      ok: false,
      status: 409,
      code: "RESTORE_CATEGORY_REQUIRED",
    });
    expect(await statusOf(p)).toBe("archived");
    expect((await prisma.category.findUniqueOrThrow({ where: { id: archivedCat } })).status).toBe(
      "archived",
    );

    const otherArchived = await category(s, "archived");
    expect(await lifecycle(s, p, "restore", { categoryId: otherArchived })).toMatchObject({
      ok: false,
      code: "CATEGORY_ARCHIVED",
    });
    const foreign = await category(await setupStore());
    expect(await lifecycle(s, p, "restore", { categoryId: foreign })).toMatchObject({
      ok: false,
      code: "CATEGORY_NOT_FOUND",
    });
    expect(await statusOf(p)).toBe("archived");

    const active = await category(s);
    expect(await lifecycle(s, p, "restore", { categoryId: active })).toEqual({
      ok: true,
      status: "inactive",
    });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.productId } })).categoryId).toBe(
      active,
    );
    expect((await prisma.category.findUniqueOrThrow({ where: { id: archivedCat } })).status).toBe(
      "archived",
    );
  });

  it("explicit categoryId null removes the archived category", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const archivedCat = await category(s, "archived");
    const p = await addProduct(s, { status: "archived", categoryId: archivedCat });
    expect(await lifecycle(s, p, "restore", { categoryId: null })).toEqual({
      ok: true,
      status: "inactive",
    });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.productId } })).categoryId).toBeNull();
    expect(await lifecycle(s, p, "restore")).toMatchObject({ code: "INVALID_TRANSITION" });
  });
});

describe("existing committed work after discontinue (Postgres)", () => {
  it("A: confirmed sales order fulfils; nothing is auto-cancelled or adjusted", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 10);
    const orderId = await confirmedOrder(s, p, 4);
    expect(await lifecycle(s, p, "discontinue")).toEqual({ ok: true, status: "discontinued" });
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe(
      "CONFIRMED",
    );
    expect(await balance(s, p)).toEqual({ onHand: 10, reserved: 4 });
    expect(
      await prisma.productStoreConfiguration.count({ where: { productId: p.productId, enabled: true } }),
    ).toBe(1);
    expect(await fulfillOrder(actorOf(s), orderId)).toMatchObject({ ok: true, status: "FULFILLED" });
    expect(await balance(s, p)).toEqual({ onHand: 6, reserved: 0 });
  });

  it("B: ordered purchase order receives", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 1);
    const po = await orderedPo(s, p, 3);
    await lifecycle(s, p, "discontinue");
    expect(await receivePo(s, po, 3)).toMatchObject({ ok: true, status: "RECEIVED" });
    expect((await balance(s, p)).onHand).toBe(4);
  });

  it("C: in-transit transfer receives", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 5);
    await opening(s, p, 1, s.shop);
    const transferId = await shippedTransfer(s, p, 3);
    await lifecycle(s, p, "discontinue");
    expect(await receiveTransfer(actorOf(s), transferId)).toMatchObject({ ok: true, status: "COMPLETED" });
    expect((await balance(s, p, s.shop)).onHand).toBe(4);
  });

  for (const status of ["inactive", "discontinued", "archived"] as const) {
    it(`D: ${status} blocks every new commitment`, async ({ skip }) => {
      if (dbUnavailable) skip();
      const s = await setupStore();
      const p = await addProduct(s);
      await opening(s, p, 5);
      const fresh = await addProduct(s);
      const order = status === "archived" ? null : await draftOrder(s, p);
      const po = status === "archived" ? null : await draftPo(s, p);
      const transfer = status === "archived" ? null : await draftTransfer(s, p, 1);
      await prisma.product.updateMany({
        where: { id: { in: [p.productId, fresh.productId] } },
        data: { status },
      });
      const blocked = { ok: false, code: "PRODUCT_STATUS_BLOCKED" };

      expect(await createOrder(actorOf(s), s.storeId, {
        warehouseId: s.main,
        lines: [{ skuId: p.skuId, quantity: 1, unitPrice: 1 }],
      })).toMatchObject(blocked);
      expect(await createPurchaseOrder(actorOf(s), s.storeId, {
        supplierId: s.supplierId,
        warehouseId: s.main,
        lines: [{ skuId: p.skuId, quantityOrdered: 1, unitCost: 1 }],
      })).toMatchObject(blocked);
      expect(await createTransfer(actorOf(s), {
        fromWarehouseId: s.main,
        toWarehouseId: s.shop,
        lines: [{ skuId: p.skuId, quantity: 1 }],
      })).toMatchObject(blocked);
      expect(
        await initializeOpeningStock(actorOf(s), { warehouseId: s.main, skuId: fresh.skuId, quantity: 1 }),
      ).toMatchObject(blocked);
      expect(
        await receiveStock(actorOf(s), { warehouseId: s.main, skuId: p.skuId, quantity: 1 }),
      ).toMatchObject(blocked);
      if (order && po && transfer) {
        expect(await confirmOrder(actorOf(s), order)).toMatchObject(blocked);
        expect(await orderPurchaseOrder(actorOf(s), po.purchaseOrderId)).toMatchObject(blocked);
        expect(await shipTransfer(actorOf(s), transfer)).toMatchObject(blocked);
      }
      expect(await balance(s, p)).toEqual({ onHand: 5, reserved: 0 });
    }, 30_000);
  }
});

describe("archive readiness (Postgres)", () => {
  async function expectBlocked(s: Store, p: Product, blockers: string[]) {
    const result = await lifecycle(s, p, "archive");
    expect(result).toMatchObject({ ok: false, status: 409, code: "ARCHIVE_BLOCKED" });
    if (!result.ok) {
      expect(result.details?.blockers).toEqual(blockers);
      expect(result.error).not.toMatch(/c[a-z0-9]{20,}/);
    }
    expect(await statusOf(p)).not.toBe("archived");
  }

  it("1. on-hand stock blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 5);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["ON_HAND_STOCK"]);
  });

  it("2. reserved stock blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 5);
    await confirmedOrder(s, p, 2);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["ON_HAND_STOCK", "RESERVED_STOCK", "CONFIRMED_SALES_ORDERS"]);
  });

  it("3. a confirmed sales order blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    await confirmedOrder(s, p);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["CONFIRMED_SALES_ORDERS"]);
  });

  it("4. a draft sales order blocks archive; cancelling it unblocks", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    const orderId = await draftOrder(s, p);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["DRAFT_SALES_ORDERS"]);
    expect((await cancelOrder(actorOf(s), orderId)).ok).toBe(true);
    expect(await lifecycle(s, p, "archive")).toEqual({ ok: true, status: "archived" });
  });

  it("5. an ordered purchase order blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    await orderedPo(s, p);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["ORDERED_PURCHASE_ORDERS"]);
  });

  it("6. a draft purchase order blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    await draftPo(s, p);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["DRAFT_PURCHASE_ORDERS"]);
  });

  it("7. a draft transfer blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 2);
    const transferId = await draftTransfer(s, p, 2);
    await writeOff(s, p, 2);
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["DRAFT_TRANSFERS"]);
    expect((await cancelTransfer(actorOf(s), transferId)).ok).toBe(true);
    expect(await lifecycle(s, p, "archive")).toEqual({ ok: true, status: "archived" });
  });

  it("8. an in-transit transfer blocks archive even with zero on-hand everywhere", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 2);
    await shippedTransfer(s, p, 2);
    expect(await balance(s, p)).toEqual({ onHand: 0, reserved: 0 });
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["IN_TRANSIT_TRANSFERS"]);
  });

  it("9. a partially received purchase order blocks archive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    const po = await orderedPo(s, p, 5);
    expect(await receivePo(s, po, 2)).toMatchObject({ ok: true, status: "PARTIALLY_RECEIVED" });
    await lifecycle(s, p, "discontinue");
    await expectBlocked(s, p, ["PARTIALLY_RECEIVED_PURCHASE_ORDERS"]);
  });

  it("closed documents and written-off stock no longer block; archive is terminal for activation", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 3);
    const orderId = await confirmedOrder(s, p, 1);
    await fulfillOrder(actorOf(s), orderId);
    await lifecycle(s, p, "discontinue");
    await writeOff(s, p, 2);
    expect(await lifecycle(s, p, "archive")).toEqual({ ok: true, status: "archived" });
    expect(await lifecycle(s, p, "activate")).toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("draft → archived uses the same checks", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { status: "draft" });
    expect(await lifecycle(s, p, "archive")).toEqual({ ok: true, status: "archived" });
  });
});

describe("type change guard D-3 (Postgres)", () => {
  it("stocked → non_stocked is blocked by stock and allowed once clear", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 2);
    expect(await updateProduct(actorOf(s), p.productId, { storeId: s.storeId, type: "non_stocked" })).toMatchObject({
      ok: false,
      status: 409,
      code: "TYPE_CHANGE_BLOCKED",
      details: { blockers: ["ON_HAND_STOCK"] },
    });
    await writeOff(s, p, 2);
    expect(
      (await updateProduct(actorOf(s), p.productId, { storeId: s.storeId, type: "non_stocked" })).ok,
    ).toBe(true);
  });

  it("non_stocked → stocked is blocked by a confirmed order but not by a draft", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s, { type: "non_stocked" });
    const confirmed = await confirmedOrder(s, p);
    await draftOrder(s, p);
    expect(await updateProduct(actorOf(s), p.productId, { storeId: s.storeId, type: "stocked" })).toMatchObject({
      code: "TYPE_CHANGE_BLOCKED",
      details: { blockers: ["CONFIRMED_SALES_ORDERS"] },
    });
    await cancelOrder(actorOf(s), confirmed);
    expect(
      (await updateProduct(actorOf(s), p.productId, { storeId: s.storeId, type: "stocked" })).ok,
    ).toBe(true);
  });
});

describe("authorization and tenancy (Postgres)", () => {
  it("a read-only catalogue member (OPERATOR) cannot change status", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const operatorId = await newUser("operator");
    await prisma.organizationMember.create({
      data: { organizationId: s.organizationId, userId: operatorId, role: "OPERATOR" },
    });
    await prisma.storeMember.create({
      data: { storeId: s.storeId, userId: operatorId, memberRole: "operator" },
    });
    const p = await addProduct(s);
    expect(
      await applyProductLifecycle({ id: operatorId, role: "user" }, p.productId, {
        storeId: s.storeId,
        action: "discontinue",
      }),
    ).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" });
    expect(await statusOf(p)).toBe("active");
  });

  it("another organization cannot see or change the product", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await setupStore();
    const b = await setupStore();
    const p = await addProduct(a);
    expect(
      await applyProductLifecycle(actorOf(b), p.productId, { storeId: b.storeId, action: "discontinue" }),
    ).toMatchObject({ ok: false, status: 404, code: "PRODUCT_NOT_FOUND" });
    expect(
      await applyProductLifecycle(actorOf(b), p.productId, { storeId: a.storeId, action: "discontinue" }),
    ).toMatchObject({ ok: false, status: 404, code: "STORE_NOT_FOUND" });
    expect(await statusOf(p)).toBe("active");
  });
});

describe("lifecycle races (Postgres)", () => {
  it("Race 1a: confirm in flight, then discontinue: discontinue waits; the order was confirmed while active", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 5);
    const orderId = await draftOrder(s, p, 2);

    // Pause confirm after its gate (Sku share held) at the balance lock.
    const h = holdInTx(lockBalanceRow(s.main, p));
    await h.held;
    const confirm = track(confirmOrder(actorOf(s), orderId));
    await sleep(300);
    const discontinue = track(lifecycle(s, p, "discontinue"));
    await sleep(400);
    expect(confirm.state.settled).toBe(false);
    expect(discontinue.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await confirm.promise).toMatchObject({ ok: true, status: "CONFIRMED" });
    expect(await discontinue.promise).toEqual({ ok: true, status: "discontinued" });
    expect(await balance(s, p)).toEqual({ onHand: 5, reserved: 2 });
  }, 30_000);

  it("Race 1b: discontinue in flight, then confirm: confirm waits and is refused", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 5);
    const orderId = await draftOrder(s, p, 2);

    // Pause discontinue after its Sku FOR UPDATE, at the Product row.
    const h = holdInTx(lockProductRow(p));
    await h.held;
    const discontinue = track(lifecycle(s, p, "discontinue"));
    await sleep(300);
    const confirm = track(confirmOrder(actorOf(s), orderId));
    await sleep(400);
    expect(discontinue.state.settled).toBe(false);
    expect(confirm.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await discontinue.promise).toEqual({ ok: true, status: "discontinued" });
    expect(await confirm.promise).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(await balance(s, p)).toEqual({ onHand: 5, reserved: 0 });
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("DRAFT");
  }, 30_000);

  it("Race 1c: free race confirm + discontinue: final state is always consistent", async ({ skip }) => {
    if (dbUnavailable) skip();
    for (let i = 0; i < 5; i++) {
      const s = await setupStore();
      const p = await addProduct(s);
      await opening(s, p, 5);
      const orderId = await draftOrder(s, p, 2);
      const [confirmed, discontinued] = await Promise.all([
        confirmOrder(actorOf(s), orderId),
        lifecycle(s, p, "discontinue"),
      ]);
      expect(discontinued).toEqual({ ok: true, status: "discontinued" });
      const order = await prisma.salesOrder.findUniqueOrThrow({ where: { id: orderId } });
      expect(order.status).toBe(confirmed.ok ? "CONFIRMED" : "DRAFT");
      expect((await balance(s, p)).reserved).toBe(confirmed.ok ? 2 : 0);
      if (!confirmed.ok) expect(confirmed.code).toBe("PRODUCT_STATUS_BLOCKED");
    }
  }, 60_000);

  it("Race 2: confirm in flight + discontinue → archive: archive sees the commitment and is blocked", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 2);
    const orderId = await draftOrder(s, p, 2);

    const h = holdInTx(lockBalanceRow(s.main, p));
    await h.held;
    const confirm = track(confirmOrder(actorOf(s), orderId));
    await sleep(300);
    const retire = track(
      (async () => [await lifecycle(s, p, "discontinue"), await lifecycle(s, p, "archive")] as const)(),
    );
    await sleep(400);
    expect(confirm.state.settled).toBe(false);
    expect(retire.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await confirm.promise).toMatchObject({ ok: true, status: "CONFIRMED" });
    const [discontinued, archived] = await retire.promise;
    expect(discontinued).toEqual({ ok: true, status: "discontinued" });
    expect(archived).toMatchObject({ ok: false, code: "ARCHIVE_BLOCKED" });
    if (!archived.ok) {
      expect(archived.details?.blockers).toEqual([
        "ON_HAND_STOCK",
        "RESERVED_STOCK",
        "CONFIRMED_SALES_ORDERS",
      ]);
    }
    expect(await statusOf(p)).toBe("discontinued");
  }, 30_000);

  it("Race 3: discontinue + archive in flight, then new commitments: they wait and are refused", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    const fresh = await addProduct(s);

    // One transaction retires the product (still "active" to other readers until commit).
    const h = holdInTx(async (tx) => {
      for (const action of ["discontinue", "archive"] as const) {
        const r = await transitionProductInTx(tx, s.organizationId, p.productId, { action });
        if (!r.ok) throw new Error(r.error);
      }
    });
    await h.held;
    const create = track(
      createOrder(actorOf(s), s.storeId, {
        warehouseId: s.main,
        lines: [{ skuId: p.skuId, quantity: 1, unitPrice: 1 }],
      }),
    );
    const purchase = track(
      createPurchaseOrder(actorOf(s), s.storeId, {
        supplierId: s.supplierId,
        warehouseId: s.main,
        lines: [{ skuId: p.skuId, quantityOrdered: 1, unitCost: 1 }],
      }),
    );
    const open = track(
      initializeOpeningStock(actorOf(s), { warehouseId: s.main, skuId: p.skuId, quantity: 1 }),
    );
    const unrelated = await initializeOpeningStock(actorOf(s), {
      warehouseId: s.main,
      skuId: fresh.skuId,
      quantity: 1,
    });
    expect(unrelated.ok).toBe(true);
    await sleep(400);
    expect(create.state.settled).toBe(false);
    expect(purchase.state.settled).toBe(false);
    expect(open.state.settled).toBe(false);
    h.release();
    await h.done;
    for (const r of [await create.promise, await purchase.promise, await open.promise]) {
      expect(r).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    }
    expect(await statusOf(p)).toBe("archived");
    expect(await prisma.salesOrderLine.count({ where: { skuId: p.skuId } })).toBe(0);
    expect(await prisma.purchaseOrderLine.count({ where: { skuId: p.skuId } })).toBe(0);
    expect(await prisma.inventoryBalance.count({ where: { skuId: p.skuId } })).toBe(0);
  }, 30_000);

  it("Race 4: concurrent transitions never lose an update", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    for (let i = 0; i < 5; i++) {
      const draft = await addProduct(s, { status: "draft" });
      const results = await Promise.all([lifecycle(s, draft, "activate"), lifecycle(s, draft, "activate")]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toMatchObject({ code: "INVALID_TRANSITION" });
      expect(await statusOf(draft)).toBe("active");

      const active = await addProduct(s);
      const [deactivated, discontinued] = await Promise.all([
        lifecycle(s, active, "deactivate"),
        lifecycle(s, active, "discontinue"),
      ]);
      expect(discontinued).toEqual({ ok: true, status: "discontinued" });
      if (!deactivated.ok) expect(deactivated.code).toBe("INVALID_TRANSITION");
      expect(await statusOf(active)).toBe("discontinued");
    }
  }, 60_000);

  it("Race 5: discontinue in flight + fulfil of a confirmed order: fulfil waits, then completes", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 5);
    const orderId = await confirmedOrder(s, p, 3);

    const h = holdInTx(lockProductRow(p));
    await h.held;
    const discontinue = track(lifecycle(s, p, "discontinue"));
    await sleep(300);
    const fulfil = track(fulfillOrder(actorOf(s), orderId));
    await sleep(400);
    expect(discontinue.state.settled).toBe(false);
    expect(fulfil.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await discontinue.promise).toEqual({ ok: true, status: "discontinued" });
    expect(await fulfil.promise).toMatchObject({ ok: true, status: "FULFILLED" });
    expect(await balance(s, p)).toEqual({ onHand: 2, reserved: 0 });

    const g = await addProduct(s);
    await opening(s, g, 5);
    const gOrder = await confirmedOrder(s, g, 3);
    const [gDisc, gFul] = await Promise.all([lifecycle(s, g, "discontinue"), fulfillOrder(actorOf(s), gOrder)]);
    expect(gDisc.ok && gFul.ok).toBe(true);
  }, 30_000);

  async function zeroStockWithOpening(s: Store, p: Product, warehouseId: string) {
    await opening(s, p, 1, warehouseId);
    await writeOff(s, p, 1, warehouseId);
  }

  it("Race 6a: PO receipt in flight, then archive: archive waits and sees the received stock", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await zeroStockWithOpening(s, p, s.main);
    const po = await orderedPo(s, p, 3);
    await lifecycle(s, p, "discontinue");

    const h = holdInTx(lockBalanceRow(s.main, p));
    await h.held;
    const receive = track(receivePo(s, po, 3));
    await sleep(300);
    const archive = track(lifecycle(s, p, "archive"));
    await sleep(400);
    expect(receive.state.settled).toBe(false);
    expect(archive.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await receive.promise).toMatchObject({ ok: true, status: "RECEIVED" });
    const archived = await archive.promise;
    expect(archived).toMatchObject({ ok: false, code: "ARCHIVE_BLOCKED" });
    if (!archived.ok) expect(archived.details?.blockers).toEqual(["ON_HAND_STOCK"]);
    expect(await statusOf(p)).toBe("discontinued");
  }, 30_000);

  it("Race 6b: archive in flight, then PO receipt: archive is blocked by the open PO; the receipt completes", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await zeroStockWithOpening(s, p, s.main);
    const po = await orderedPo(s, p, 3);
    await lifecycle(s, p, "discontinue");

    const h = holdInTx(lockProductRow(p));
    await h.held;
    const archive = track(lifecycle(s, p, "archive"));
    await sleep(300);
    const receive = track(receivePo(s, po, 3));
    await sleep(400);
    expect(archive.state.settled).toBe(false);
    expect(receive.state.settled).toBe(false);
    h.release();
    await h.done;
    const archived = await archive.promise;
    expect(archived).toMatchObject({ ok: false, code: "ARCHIVE_BLOCKED" });
    if (!archived.ok) expect(archived.details?.blockers).toEqual(["ORDERED_PURCHASE_ORDERS"]);
    expect(await receive.promise).toMatchObject({ ok: true, status: "RECEIVED" });
    expect(await statusOf(p)).toBe("discontinued");
  }, 30_000);

  it("Race 7a: transfer receipt in flight, then archive: archive waits and sees the received stock", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 2);
    await zeroStockWithOpening(s, p, s.shop);
    const transferId = await shippedTransfer(s, p, 2);
    await lifecycle(s, p, "discontinue");

    const h = holdInTx(lockBalanceRow(s.shop, p));
    await h.held;
    const receive = track(receiveTransfer(actorOf(s), transferId));
    await sleep(300);
    const archive = track(lifecycle(s, p, "archive"));
    await sleep(400);
    expect(receive.state.settled).toBe(false);
    expect(archive.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await receive.promise).toMatchObject({ ok: true, status: "COMPLETED" });
    const archived = await archive.promise;
    expect(archived).toMatchObject({ ok: false, code: "ARCHIVE_BLOCKED" });
    if (!archived.ok) expect(archived.details?.blockers).toEqual(["ON_HAND_STOCK"]);
  }, 30_000);

  it("Race 7b: archive in flight, then transfer receipt: archive is blocked by the in-transit transfer", async ({ skip }) => {
    if (dbUnavailable) skip();
    const s = await setupStore();
    const p = await addProduct(s);
    await opening(s, p, 2);
    await zeroStockWithOpening(s, p, s.shop);
    const transferId = await shippedTransfer(s, p, 2);
    await lifecycle(s, p, "discontinue");

    const h = holdInTx(lockProductRow(p));
    await h.held;
    const archive = track(lifecycle(s, p, "archive"));
    await sleep(300);
    const receive = track(receiveTransfer(actorOf(s), transferId));
    await sleep(400);
    expect(archive.state.settled).toBe(false);
    expect(receive.state.settled).toBe(false);
    h.release();
    await h.done;
    const archived = await archive.promise;
    expect(archived).toMatchObject({ ok: false, code: "ARCHIVE_BLOCKED" });
    if (!archived.ok) expect(archived.details?.blockers).toEqual(["IN_TRANSIT_TRANSFERS"]);
    expect(await receive.promise).toMatchObject({ ok: true, status: "COMPLETED" });
    expect(await statusOf(p)).toBe("discontinued");
  }, 30_000);
});
