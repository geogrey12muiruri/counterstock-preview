/**
 * Inventory balance invariant 0 ≤ reserved ≤ onHand (Phase 3 / M10) against
 * real Postgres: command-level guards, the M10 CHECKs, fulfilment as one
 * atomic consume, purchasing, and concurrent writers on the same balance.
 * Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import { adjustStock, initializeOpeningStock } from "@/server/inventory/inventory-commands";
import {
  consumeReservedStock,
  lockInventoryBalance,
  releaseReservedQuantity,
  reserveQuantity,
} from "@/server/inventory/reserve-stock";
import { InventoryError } from "@/server/inventory/inventory-errors";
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

const tag = `vitest-invariant-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(opening = 10) {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "Invariant Test" },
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
  const s = {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: store.warehouses[0]!.id,
    supplierId: supplier.id,
  };
  const skuId = await addSku(s, opening);
  return { ...s, skuId };
}

type Fixture = Awaited<ReturnType<typeof setup>>;

async function addSku(
  s: { organizationId: string; storeId: string; warehouseId: string; userId: string },
  opening: number,
) {
  const product = await prisma.product.create({
    data: {
      organizationId: s.organizationId,
      name: `${tag}-product-${seq++}`,
      status: "active",
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
      storeConfigs: { create: { storeId: s.storeId } },
    },
    select: { sku: { select: { id: true } } },
  });
  const skuId = product.sku!.id;
  const opened = await initializeOpeningStock(
    { id: s.userId, role: "user" },
    { warehouseId: s.warehouseId, skuId, quantity: opening },
  );
  if (!opened.ok) throw new Error(opened.error);
  return skuId;
}

function actorOf(f: Fixture) {
  return { id: f.userId, role: "user" as const };
}

async function balanceOf(f: Fixture, skuId = f.skuId) {
  const b = await prisma.inventoryBalance.findUniqueOrThrow({
    where: { warehouseId_skuId: { warehouseId: f.warehouseId, skuId } },
    select: { id: true, quantityOnHand: true, quantityReserved: true },
  });
  return { id: b.id, onHand: Number(b.quantityOnHand), reserved: Number(b.quantityReserved) };
}

async function movementCount(f: Fixture, skuId = f.skuId) {
  return prisma.stockMovement.count({ where: { warehouseId: f.warehouseId, skuId } });
}

/** Balance equals the movement ledger and satisfies 0 ≤ reserved ≤ onHand. */
async function expectConsistent(f: Fixture, skuId = f.skuId) {
  const bal = await balanceOf(f, skuId);
  const agg = await prisma.stockMovement.aggregate({
    where: { warehouseId: f.warehouseId, skuId },
    _sum: { quantityDelta: true },
  });
  expect(Number(agg._sum.quantityDelta ?? 0)).toBe(bal.onHand);
  expect(bal.reserved).toBeGreaterThanOrEqual(0);
  expect(bal.reserved).toBeLessThanOrEqual(bal.onHand);
  return bal;
}

async function draftOrder(f: Fixture, quantity: number, skuId = f.skuId) {
  const created = await createOrder(actorOf(f), f.storeId, {
    warehouseId: f.warehouseId,
    lines: [{ skuId, quantity, unitPrice: 1 }],
  });
  if (!created.ok) throw new Error(created.error);
  return created.orderId;
}

async function confirmedOrder(f: Fixture, quantity: number) {
  const orderId = await draftOrder(f, quantity);
  const confirmed = await confirmOrder(actorOf(f), orderId);
  if (!confirmed.ok) throw new Error(confirmed.error);
  return orderId;
}

function decrease(f: Fixture, by: number) {
  return adjustStock(actorOf(f), {
    warehouseId: f.warehouseId,
    skuId: f.skuId,
    mode: "delta",
    quantityDelta: -by,
    reasonCode: "DAMAGE",
  });
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e instanceof InventoryError ? e.code : String(e);
  }
}

/**
 * Open a transaction that runs `hold` (taking the balance lock), then waits
 * until released. Resolves `held` once the lock is taken.
 */
function holdInTx(hold: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<unknown>) {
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

function track<T>(p: Promise<T>) {
  const state = { settled: false };
  const tracked = p.finally(() => {
    state.settled = true;
  });
  return { promise: tracked, state };
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "InventoryBalance" LIMIT 1`;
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

describe("balance invariant (Postgres)", () => {
  it("1. reserve within available increases reserved only", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 4);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 4 });
  });

  it("2. reserve beyond available is rejected and changes nothing", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 7);
    const orderId = await draftOrder(f, 4);
    expect(await confirmOrder(actorOf(f), orderId)).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_STOCK",
    });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 7 });
  });

  it("3. release beyond reserved is rejected; reserved never goes negative", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 3);
    const code = await codeOf(
      prisma.$transaction((tx) => releaseReservedQuantity(tx, f.warehouseId, f.skuId, 4)),
    );
    expect(code).toBe("INSUFFICIENT_RESERVED");
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 3 });
  });

  it("4. release and reserve reject zero, negative and over-precision quantities", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 3);
    for (const qty of [0, -1, 1.00001]) {
      expect(
        await codeOf(prisma.$transaction((tx) => releaseReservedQuantity(tx, f.warehouseId, f.skuId, qty))),
      ).toBe("INVALID_QUANTITY");
      expect(
        await codeOf(prisma.$transaction((tx) => reserveQuantity(tx, f.warehouseId, f.skuId, qty))),
      ).toBe("INVALID_QUANTITY");
    }
    // Phase 2: measured-scale fractions are valid at the inventory engine.
    expect(
      await codeOf(prisma.$transaction((tx) => reserveQuantity(tx, f.warehouseId, f.skuId, 1.5))),
    ).toBe("OK");
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 4.5 });
  });

  it("5. a decrease below reserved is rejected without a movement", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 6);
    const movements = await movementCount(f);
    expect(await decrease(f, 5)).toMatchObject({ ok: false, code: "INSUFFICIENT_AVAILABLE" });
    expect(await movementCount(f)).toBe(movements);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 6 });
  });

  it("6. a decrease down to exactly reserved is allowed", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 6);
    expect((await decrease(f, 4)).ok).toBe(true);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 6, reserved: 6 });
  });

  it("7. setTo is validated against reserved under the lock", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 6);
    const setTo = (countedQuantity: number) =>
      adjustStock(actorOf(f), {
        warehouseId: f.warehouseId,
        skuId: f.skuId,
        mode: "setTo",
        countedQuantity,
        reasonCode: "COUNT",
      });
    expect(await setTo(5)).toMatchObject({ ok: false, code: "INSUFFICIENT_AVAILABLE" });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 6 });
    expect((await setTo(6)).ok).toBe(true);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 6, reserved: 6 });
  });

  it("8. M10 CHECKs reject direct violating writes", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const { id } = await balanceOf(f);
    const violations: Array<[string, () => Promise<unknown>]> = [
      [
        "InventoryBalance_reserved_lte_onhand",
        () => prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityReserved" = 11 WHERE id = ${id}`,
      ],
      [
        "InventoryBalance_quantityOnHand_nonnegative",
        () => prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityOnHand" = -1 WHERE id = ${id}`,
      ],
      [
        "InventoryBalance_quantityReserved_nonnegative",
        () => prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityReserved" = -1 WHERE id = ${id}`,
      ],
    ];
    for (const [constraint, write] of violations) {
      await expect(write()).rejects.toThrow(constraint);
    }
    // Two-step "decrement then release" at reserved = onHand trips the CHECK.
    await prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityReserved" = 10 WHERE id = ${id}`;
    await expect(
      prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityOnHand" = 9 WHERE id = ${id}`,
    ).rejects.toThrow("InventoryBalance_reserved_lte_onhand");
    expect(await balanceOf(f)).toMatchObject({ onHand: 10, reserved: 10 });
  });
});

describe("fulfilment consumes the reservation atomically (Postgres)", () => {
  it("9. fulfil decrements on-hand and reserved together with one SALE movement", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const orderId = await confirmedOrder(f, 4);
    await confirmedOrder(f, 2);
    expect(await fulfillOrder(actorOf(f), orderId)).toMatchObject({ ok: true, status: "FULFILLED" });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 6, reserved: 2 });
    const sale = await prisma.stockMovement.findFirstOrThrow({
      where: { referenceId: orderId, movementType: "SALE" },
    });
    expect(Number(sale.quantityDelta)).toBe(-4);
    expect(Number(sale.quantityBefore)).toBe(10);
    expect(Number(sale.quantityAfter)).toBe(6);
  });

  it("10. fulfil succeeds when the whole on-hand is reserved", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(5);
    const orderId = await confirmedOrder(f, 5);
    expect(await fulfillOrder(actorOf(f), orderId)).toMatchObject({ ok: true, status: "FULFILLED" });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 0, reserved: 0 });
  });

  it("11. a short reservation or a second fulfil fails with no movement and no balance change", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const orderId = await confirmedOrder(f, 4);
    const { id } = await balanceOf(f);
    await prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityReserved" = 3 WHERE id = ${id}`;
    const movements = await movementCount(f);
    expect(await fulfillOrder(actorOf(f), orderId)).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_RESERVED",
    });
    expect(await movementCount(f)).toBe(movements);
    expect(await balanceOf(f)).toMatchObject({ onHand: 10, reserved: 3 });
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe(
      "CONFIRMED",
    );

    await prisma.$executeRaw`UPDATE "InventoryBalance" SET "quantityReserved" = 4 WHERE id = ${id}`;
    expect((await fulfillOrder(actorOf(f), orderId)).ok).toBe(true);
    expect(await fulfillOrder(actorOf(f), orderId)).toMatchObject({
      ok: false,
      code: "ORDER_INVALID_STATUS",
    });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 6, reserved: 0 });
  });
});

describe("purchasing keeps the invariant (Postgres)", () => {
  async function orderedPo(f: Fixture, quantityOrdered: number) {
    const po = await createPurchaseOrder(actorOf(f), f.storeId, {
      supplierId: f.supplierId,
      warehouseId: f.warehouseId,
      lines: [{ skuId: f.skuId, quantityOrdered, unitCost: 1 }],
    });
    if (!po.ok) throw new Error(po.error);
    const ordered = await orderPurchaseOrder(actorOf(f), po.purchaseOrderId);
    if (!ordered.ok) throw new Error(ordered.error);
    const line = await prisma.purchaseOrderLine.findFirstOrThrow({
      where: { purchaseOrderId: po.purchaseOrderId },
    });
    return { purchaseOrderId: po.purchaseOrderId, lineId: line.id };
  }

  it("12. receiving raises on-hand only; existing reservations are untouched", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(4);
    await confirmedOrder(f, 4);
    const po = await orderedPo(f, 5);
    expect(
      await receivePurchaseOrder(actorOf(f), po.purchaseOrderId, {
        lines: [{ purchaseOrderLineId: po.lineId, quantityReceived: 5 }],
      }),
    ).toMatchObject({ ok: true, status: "RECEIVED" });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 9, reserved: 4 });
  });

  it("13. concurrent receipts of the same PO cannot over-receive", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(1);
    const po = await orderedPo(f, 5);
    const receive = () =>
      receivePurchaseOrder(actorOf(f), po.purchaseOrderId, {
        lines: [{ purchaseOrderLineId: po.lineId, quantityReceived: 4 }],
      });
    const results = await Promise.all([receive(), receive()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, code: "OVER_RECEIVE" });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 5, reserved: 0 });
  }, 30_000);
});

describe("concurrent writers on one balance (Postgres)", () => {
  it("14. two reservations for more than available: exactly one wins", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const a = await draftOrder(f, 6);
    const b = await draftOrder(f, 6);
    const results = await Promise.all([confirmOrder(actorOf(f), a), confirmOrder(actorOf(f), b)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 6 });
  }, 30_000);

  it("14b. multi-line reservations in opposite line order do not deadlock", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const other = await addSku(f, 10);
    const mk = async (first: string, second: string) => {
      const created = await createOrder(actorOf(f), f.storeId, {
        warehouseId: f.warehouseId,
        lines: [
          { skuId: first, quantity: 2, unitPrice: 1 },
          { skuId: second, quantity: 2, unitPrice: 1 },
        ],
      });
      if (!created.ok) throw new Error(created.error);
      return created.orderId;
    };
    const orders = [
      await mk(f.skuId, other),
      await mk(other, f.skuId),
      await mk(f.skuId, other),
      await mk(other, f.skuId),
    ];
    const results = await Promise.all(orders.map((id) => confirmOrder(actorOf(f), id)));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 10, reserved: 8 });
    expect(await expectConsistent(f, other)).toMatchObject({ onHand: 10, reserved: 8 });
  }, 30_000);

  it("15. reserve + decrease: the decrease waits for the reservation and then sees it", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const h = holdInTx((tx) => reserveQuantity(tx, f.warehouseId, f.skuId, 6));
    await h.held;
    const dec = track(decrease(f, 6));
    await sleep(400);
    expect(dec.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await dec.promise).toMatchObject({ ok: false, code: "INSUFFICIENT_AVAILABLE" });
    expect(await balanceOf(f)).toMatchObject({ onHand: 10, reserved: 6 });

    // Racing commands: whichever runs first, the other is refused.
    const g = await setup(10);
    const orderId = await draftOrder(g, 6);
    const [confirmed, decreased] = await Promise.all([confirmOrder(actorOf(g), orderId), decrease(g, 6)]);
    expect([confirmed.ok, decreased.ok].filter(Boolean)).toHaveLength(1);
    await expectConsistent(g);
  }, 30_000);

  it("16. fulfilment + adjustment serialize on the balance and both apply", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const orderId = await confirmedOrder(f, 5);
    const h = holdInTx((tx) => lockInventoryBalance(tx, f.warehouseId, f.skuId, { ensureRow: false }));
    await h.held;
    const ful = track(fulfillOrder(actorOf(f), orderId));
    const adj = track(decrease(f, 5));
    await sleep(400);
    expect(ful.state.settled).toBe(false);
    expect(adj.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await ful.promise).toMatchObject({ ok: true, status: "FULFILLED" });
    expect((await adj.promise).ok).toBe(true);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 0, reserved: 0 });

    // A write-off that would eat into the reservation is refused in either order.
    const g = await setup(10);
    const gOrder = await confirmedOrder(g, 5);
    const [fulfilled, writeOff] = await Promise.all([fulfillOrder(actorOf(g), gOrder), decrease(g, 6)]);
    expect(fulfilled).toMatchObject({ ok: true, status: "FULFILLED" });
    expect(writeOff.ok).toBe(false);
    expect(await expectConsistent(g)).toMatchObject({ onHand: 5, reserved: 0 });
  }, 30_000);

  it("17. consume + release of the same reservation: exactly one succeeds", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    await confirmedOrder(f, 5);
    const input = {
      warehouseId: f.warehouseId,
      skuId: f.skuId,
      quantity: 5,
      movementType: "SALE" as const,
      createdById: f.userId,
    };
    const h = holdInTx((tx) => consumeReservedStock(tx, input));
    await h.held;
    const rel = track(
      codeOf(prisma.$transaction((tx) => releaseReservedQuantity(tx, f.warehouseId, f.skuId, 5))),
    );
    await sleep(400);
    expect(rel.state.settled).toBe(false);
    h.release();
    await h.done;
    expect(await rel.promise).toBe("INSUFFICIENT_RESERVED");
    expect(await expectConsistent(f)).toMatchObject({ onHand: 5, reserved: 0 });

    // Order level: fulfil vs cancel of one order.
    const g = await setup(10);
    const orderId = await confirmedOrder(g, 5);
    const [fulfilled, cancelled] = await Promise.all([
      fulfillOrder(actorOf(g), orderId),
      cancelOrder(actorOf(g), orderId),
    ]);
    expect([fulfilled.ok, cancelled.ok].filter(Boolean)).toHaveLength(1);
    const status = (await prisma.salesOrder.findUniqueOrThrow({ where: { id: orderId } })).status;
    const bal = await expectConsistent(g);
    expect(bal.reserved).toBe(0);
    expect(bal.onHand).toBe(status === "FULFILLED" ? 5 : 10);
  }, 30_000);
});

describe("quantityMode inventory enforcement (Postgres)", () => {
  it("rejects fractional discrete adjustment without balance or movement change", async ({
    skip,
  }) => {
    if (dbUnavailable) skip();
    const f = await setup(14);
    const before = await expectConsistent(f);
    expect(before).toMatchObject({ onHand: 14, reserved: 0 });
    const movesBefore = await movementCount(f);

    const rejected = await adjustStock(actorOf(f), {
      warehouseId: f.warehouseId,
      skuId: f.skuId,
      mode: "delta",
      quantityDelta: 0.5,
      reasonCode: "FOUND",
    });
    expect(rejected).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });

    const after = await expectConsistent(f);
    expect(after).toMatchObject({ onHand: 14, reserved: 0 });
    expect(await movementCount(f)).toBe(movesBefore);
  });

  it("accepts fractional measured adjustment and keeps ledger consistent", async ({
    skip,
  }) => {
    if (dbUnavailable) skip();
    const f = await setup(10);
    const sku = await prisma.sku.findUniqueOrThrow({
      where: { id: f.skuId },
      select: { productId: true },
    });
    await prisma.product.update({
      where: { id: sku.productId },
      data: { quantityMode: "measured", unitLabel: "m" },
    });

    const adj = await adjustStock(actorOf(f), {
      warehouseId: f.warehouseId,
      skuId: f.skuId,
      mode: "delta",
      quantityDelta: -1.5,
      reasonCode: "DAMAGE",
    });
    expect(adj.ok).toBe(true);
    expect(await expectConsistent(f)).toMatchObject({ onHand: 8.5, reserved: 0 });
  });
});
