/**
 * SKU code immutability once used (T2.1) against real Postgres, including the
 * concurrent first-use race. Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import { changeSkuCode, listProducts } from "@/server/catalogue/product-service";
import { lockSkusForUpdate } from "@/server/catalogue/sku-lock";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-skulock-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "SKU Lock Test" },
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
      warehouses: {
        create: [
          { organizationId: org.id, name: "A", type: "main" },
          { organizationId: org.id, name: "B", type: "main" },
        ],
      },
    },
    select: { id: true, warehouses: { select: { id: true }, orderBy: { name: "asc" } } },
  });
  const code = `${tag}-SKU-${seq++}`.toUpperCase();
  const product = await prisma.product.create({
    data: {
      organizationId: org.id,
      name: `${tag}-product-${seq++}`,
      status: "active",
      sku: { create: { code } },
      storeConfigs: { create: { storeId: store.id } },
    },
    select: { id: true, sku: { select: { id: true } } },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseA: store.warehouses[0]!.id,
    warehouseB: store.warehouses[1]!.id,
    productId: product.id,
    skuId: product.sku!.id,
    code,
  };
}

type Fixture = Awaited<ReturnType<typeof setup>>;

function actorOf(f: Fixture) {
  return { id: f.userId, role: "user" as const };
}

function movementData(f: Fixture) {
  return {
    organizationId: f.organizationId,
    warehouseId: f.warehouseA,
    skuId: f.skuId,
    movementType: "OPENING_STOCK" as const,
    quantityDelta: 1,
    quantityBefore: 0,
    quantityAfter: 1,
    createdById: f.userId,
  };
}

const usage = {
  movement: (f: Fixture) => prisma.stockMovement.create({ data: movementData(f) }),
  salesLine: (f: Fixture, status: "DRAFT" | "CANCELLED") =>
    prisma.salesOrder.create({
      data: {
        organizationId: f.organizationId,
        storeId: f.storeId,
        warehouseId: f.warehouseA,
        status,
        createdById: f.userId,
        lines: {
          create: {
            organizationId: f.organizationId,
            skuId: f.skuId,
            quantity: 1,
            unitPrice: new Prisma.Decimal(1),
            lineKind: "PRODUCT",
            nameSnapshot: "Lock test item",
            codeSnapshot: "LOCK-SKU",
          },
        },
      },
    }),
  purchaseLine: async (f: Fixture, status: "DRAFT" | "CANCELLED") => {
    const supplier = await prisma.supplier.create({
      data: { storeId: f.storeId, name: `${tag}-sup-${seq++}` },
    });
    return prisma.purchaseOrder.create({
      data: {
        organizationId: f.organizationId,
        storeId: f.storeId,
        supplierId: supplier.id,
        warehouseId: f.warehouseA,
        status,
        createdById: f.userId,
        lines: {
          create: {
            organizationId: f.organizationId,
            skuId: f.skuId,
            quantityOrdered: 1,
            unitCost: new Prisma.Decimal(1),
          },
        },
      },
    });
  },
  transferLine: (f: Fixture, status: "DRAFT" | "CANCELLED") =>
    prisma.stockTransfer.create({
      data: {
        organizationId: f.organizationId,
        storeId: f.storeId,
        fromWarehouseId: f.warehouseA,
        toWarehouseId: f.warehouseB,
        status,
        createdById: f.userId,
        lines: {
          create: { organizationId: f.organizationId, skuId: f.skuId, quantityRequested: 1 },
        },
      },
    }),
};

async function currentCode(skuId: string) {
  return (await prisma.sku.findUniqueOrThrow({ where: { id: skuId } })).code;
}

function newCode() {
  return `${tag}-NEW-${seq++}`.toUpperCase();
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
  await prisma.purchaseOrder.deleteMany({ where: inStores });
  await prisma.supplier.deleteMany({ where: inStores });
  await prisma.salesOrder.deleteMany({ where: inStores });
  await prisma.stockMovement.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.storeSkuSellPrice.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.productStoreConfiguration.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.warehouse.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organization.deleteMany({ where: { id: inOrgs } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}, 30_000);

describe("SKU code lock (Postgres)", () => {
  it("unused SKU → code changes", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup();
    const code = newCode();
    const result = await changeSkuCode(actorOf(f), f.productId, { storeId: f.storeId, code });
    expect(result).toEqual({ ok: true, skuCode: code });
    expect(await currentCode(f.skuId)).toBe(code);
  });

  it("price and store configuration alone do not lock the SKU", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup();
    await prisma.storeSkuSellPrice.create({
      data: {
        organizationId: f.organizationId,
        storeId: f.storeId,
        skuId: f.skuId,
        unitPrice: new Prisma.Decimal(5),
      },
    });
    const code = newCode();
    const result = await changeSkuCode(actorOf(f), f.productId, { storeId: f.storeId, code });
    expect(result.ok).toBe(true);
  });

  const lockingSources: Array<[string, (f: Fixture) => Promise<unknown>]> = [
    ["a stock movement", (f) => usage.movement(f)],
    ["a DRAFT sales order line", (f) => usage.salesLine(f, "DRAFT")],
    ["a CANCELLED sales order line", (f) => usage.salesLine(f, "CANCELLED")],
    ["a DRAFT purchase order line", (f) => usage.purchaseLine(f, "DRAFT")],
    ["a CANCELLED purchase order line", (f) => usage.purchaseLine(f, "CANCELLED")],
    ["a DRAFT transfer line", (f) => usage.transferLine(f, "DRAFT")],
    ["a CANCELLED transfer line", (f) => usage.transferLine(f, "CANCELLED")],
  ];

  for (const [label, use] of lockingSources) {
    it(`${label} → 409 SKU_CODE_LOCKED, code unchanged, list shows skuLocked`, async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await setup();
      await use(f);
      const result = await changeSkuCode(actorOf(f), f.productId, {
        storeId: f.storeId,
        code: newCode(),
      });
      expect(result).toMatchObject({ ok: false, status: 409, code: "SKU_CODE_LOCKED" });
      expect(await currentCode(f.skuId)).toBe(f.code);

      const list = await listProducts(actorOf(f), { storeId: f.storeId, showAll: true });
      expect(list.ok && list.products.find((p) => p.id === f.productId)?.skuLocked).toBe(true);
    });
  }

  it("race: a first use in flight blocks the code change, which then sees it and refuses", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup();

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let markInserted!: () => void;
    const inserted = new Promise<void>((r) => (markInserted = r));

    const firstUse = prisma.$transaction(
      async (tx) => {
        await tx.stockMovement.create({ data: movementData(f) });
        markInserted();
        await gate;
      },
      { timeout: 20_000 },
    );
    await inserted;

    let settled = false;
    const change = changeSkuCode(actorOf(f), f.productId, {
      storeId: f.storeId,
      code: newCode(),
    }).finally(() => {
      settled = true;
    });

    await sleep(500);
    expect(settled).toBe(false);

    release();
    await firstUse;
    const result = await change;
    expect(result).toMatchObject({ ok: false, status: 409, code: "SKU_CODE_LOCKED" });
    expect(await currentCode(f.skuId)).toBe(f.code);
  }, 30_000);

  it("race: a code change in flight blocks the first use until it commits", async ({ skip }) => {
    if (dbUnavailable) skip();
    const f = await setup();
    const code = newCode();

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let markLocked!: () => void;
    const locked = new Promise<void>((r) => (markLocked = r));

    const change = prisma.$transaction(
      async (tx) => {
        await lockSkusForUpdate(tx, [f.skuId]);
        await tx.sku.update({ where: { id: f.skuId }, data: { code } });
        markLocked();
        await gate;
      },
      { timeout: 20_000 },
    );
    await locked;

    let settled = false;
    const firstUse = usage.movement(f).finally(() => {
      settled = true;
    });

    await sleep(500);
    expect(settled).toBe(false);

    release();
    await change;
    await firstUse;
    expect(await currentCode(f.skuId)).toBe(code);
  }, 30_000);
});
