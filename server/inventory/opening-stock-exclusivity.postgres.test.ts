/**
 * G1 opening-stock exclusivity against real Postgres.
 * Skips when the database is unreachable.
 * Does not require the partial unique index migration to be applied — the
 * balance-row lock + post-lock check must alone serialize concurrent openers.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";
import { lockInventoryBalance } from "@/server/inventory/reserve-stock";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-g1-open-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

type FixtureBase = {
  userId: string;
  organizationId: string;
  storeId: string;
  warehouseId: string;
};

async function createFixture(): Promise<FixtureBase> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "G1 Open Test" },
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
        create: [{ organizationId: org.id, name: "Main", type: "main" }],
      },
    },
    select: { id: true, warehouses: { select: { id: true } } },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: store.warehouses[0]!.id,
  };
}

async function addStockedSku(f: FixtureBase): Promise<string> {
  const product = await prisma.product.create({
    data: {
      organizationId: f.organizationId,
      name: `${tag}-product-${seq++}`,
      status: "active",
      type: "stocked",
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
      storeConfigs: { create: { storeId: f.storeId } },
    },
    select: { sku: { select: { id: true } } },
  });
  return product.sku!.id;
}

function actorOf(f: FixtureBase) {
  return { id: f.userId, role: "user" as const };
}

async function openingCount(warehouseId: string, skuId: string) {
  return prisma.stockMovement.count({
    where: { warehouseId, skuId, movementType: "OPENING_STOCK" },
  });
}

async function onHand(warehouseId: string, skuId: string) {
  const bal = await prisma.inventoryBalance.findUnique({
    where: { warehouseId_skuId: { warehouseId, skuId } },
    select: { quantityOnHand: true },
  });
  return bal ? Number(bal.quantityOnHand) : null;
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbUnavailable = true;
  }
});

afterAll(async () => {
  if (dbUnavailable || createdOrgIds.length === 0) {
    await prisma.$disconnect().catch(() => undefined);
    return;
  }
  try {
    const inOrgs = { in: createdOrgIds };
    const inStores = { store: { organizationId: inOrgs } };
    await prisma.stockMovement.deleteMany({ where: { warehouse: inStores } });
    await prisma.inventoryBalance.deleteMany({ where: { warehouse: inStores } });
    await prisma.productStoreConfiguration.deleteMany({
      where: { organizationId: inOrgs },
    });
    await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.warehouse.deleteMany({ where: inStores });
    await prisma.storeMember.deleteMany({
      where: { store: { organizationId: inOrgs } },
    });
    await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.organizationMember.deleteMany({
      where: { organizationId: inOrgs },
    });
    await prisma.subscription.deleteMany({
      where: { organizationId: inOrgs },
    });
    await prisma.organization.deleteMany({ where: { id: inOrgs } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
}, 30_000);

describe("G1 opening-stock exclusivity (Postgres)", () => {
  it(
    "sequential second opening returns OPENING_ALREADY_SET without changing qty",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture();
      const skuId = await addStockedSku(f);
      const actor = actorOf(f);

      const first = await initializeOpeningStock(actor, {
        warehouseId: f.warehouseId,
        skuId,
        quantity: 12,
      });
      expect(first).toMatchObject({ ok: true, quantityAfter: 12 });

      const second = await initializeOpeningStock(actor, {
        warehouseId: f.warehouseId,
        skuId,
        quantity: 99,
      });
      expect(second).toMatchObject({ ok: false, code: "OPENING_ALREADY_SET" });

      expect(await openingCount(f.warehouseId, skuId)).toBe(1);
      expect(await onHand(f.warehouseId, skuId)).toBe(12);
    },
    60_000,
  );

  it(
    "concurrent openings with absent balance: exactly one wins",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture();
      const skuId = await addStockedSku(f);
      const actor = actorOf(f);

      // Absent balance: no InventoryBalance and no OPENING_STOCK yet.
      expect(
        await prisma.inventoryBalance.findUnique({
          where: {
            warehouseId_skuId: { warehouseId: f.warehouseId, skuId },
          },
        }),
      ).toBeNull();

      const results = await Promise.all([
        initializeOpeningStock(actor, {
          warehouseId: f.warehouseId,
          skuId,
          quantity: 10,
        }),
        initializeOpeningStock(actor, {
          warehouseId: f.warehouseId,
          skuId,
          quantity: 7,
        }),
      ]);

      const wins = results.filter((r) => r.ok);
      const losses = results.filter((r) => !r.ok);
      expect(wins).toHaveLength(1);
      expect(losses).toHaveLength(1);
      expect(losses[0]).toMatchObject({ code: "OPENING_ALREADY_SET" });

      const win = wins[0];
      expect(win?.ok).toBe(true);
      if (!win || !win.ok) throw new Error("expected one successful opening");

      expect(await openingCount(f.warehouseId, skuId)).toBe(1);
      expect(await onHand(f.warehouseId, skuId)).toBe(win.quantityAfter);
      // Must be exactly one attempt's quantity — never 10+7.
      expect(await onHand(f.warehouseId, skuId)).not.toBe(17);
    },
    60_000,
  );

  it(
    "concurrent openings with pre-created zero balance: exactly one wins",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture();
      const skuId = await addStockedSku(f);
      const actor = actorOf(f);

      await prisma.$transaction((tx) =>
        lockInventoryBalance(tx, f.warehouseId, skuId),
      );
      expect(await onHand(f.warehouseId, skuId)).toBe(0);
      expect(await openingCount(f.warehouseId, skuId)).toBe(0);

      const results = await Promise.all([
        initializeOpeningStock(actor, {
          warehouseId: f.warehouseId,
          skuId,
          quantity: 4,
        }),
        initializeOpeningStock(actor, {
          warehouseId: f.warehouseId,
          skuId,
          quantity: 9,
        }),
      ]);

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toMatchObject({
        code: "OPENING_ALREADY_SET",
      });
      expect(await openingCount(f.warehouseId, skuId)).toBe(1);
      const win = results.find((r) => r.ok);
      expect(win?.ok && win.quantityAfter).toBeTruthy();
      if (win?.ok) {
        expect(await onHand(f.warehouseId, skuId)).toBe(win.quantityAfter);
      }
      expect(await onHand(f.warehouseId, skuId)).not.toBe(13);
    },
    60_000,
  );
});
