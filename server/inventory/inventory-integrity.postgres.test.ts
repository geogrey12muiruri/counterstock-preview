/**
 * G26 integrity checker against real Postgres.
 * Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";
import { runInventoryIntegrityChecks } from "@/server/inventory/inventory-integrity";
import { checkInventoryIntegrity } from "@/server/inventory/inventory-integrity-service";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-g26-int-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

type Fixture = {
  userId: string;
  organizationId: string;
  storeId: string;
  warehouseId: string;
  skuId: string;
};

async function createFixture(opening = 10): Promise<Fixture> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "G26 Integrity" },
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
  const product = await prisma.product.create({
    data: {
      organizationId: org.id,
      name: `${tag}-p-${seq++}`,
      status: "active",
      type: "stocked",
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
      storeConfigs: { create: { storeId: store.id } },
    },
    select: { sku: { select: { id: true } } },
  });
  const f: Fixture = {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: store.warehouses[0]!.id,
    skuId: product.sku!.id,
  };
  const opened = await initializeOpeningStock(
    { id: f.userId, role: "user" },
    { warehouseId: f.warehouseId, skuId: f.skuId, quantity: opening },
  );
  if (!opened.ok) throw new Error(opened.error);
  return f;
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
    await prisma.stockMovement.deleteMany({
      where: { warehouse: { store: { organizationId: inOrgs } } },
    });
    await prisma.inventoryBalance.deleteMany({
      where: { warehouse: { store: { organizationId: inOrgs } } },
    });
    await prisma.productStoreConfiguration.deleteMany({
      where: { organizationId: inOrgs },
    });
    await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.warehouse.deleteMany({
      where: { store: { organizationId: inOrgs } },
    });
    await prisma.storeMember.deleteMany({
      where: { store: { organizationId: inOrgs } },
    });
    await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.organizationMember.deleteMany({
      where: { organizationId: inOrgs },
    });
    await prisma.subscription.deleteMany({ where: { organizationId: inOrgs } });
    await prisma.organization.deleteMany({ where: { id: inOrgs } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
}, 30_000);

describe("G26 inventory integrity (Postgres)", () => {
  it(
    "reports clean for a healthy opening balance",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture(8);
      const report = await runInventoryIntegrityChecks({
        storeId: f.storeId,
        warehouseId: f.warehouseId,
      });
      expect(report.balancesScanned).toBe(1);
      expect(report.findings).toEqual([]);
      expect(report.summary.ON_HAND_VS_MOVEMENTS).toBe(0);
    },
    60_000,
  );

  it(
    "detects on-hand drift after a direct balance patch (read-only)",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture(5);
      // Simulate corruption outside the inventory engine (detection target).
      await prisma.inventoryBalance.update({
        where: {
          warehouseId_skuId: {
            warehouseId: f.warehouseId,
            skuId: f.skuId,
          },
        },
        data: { quantityOnHand: 99 },
      });

      const gated = await checkInventoryIntegrity(
        { id: f.userId, role: "user" },
        f.storeId,
        { warehouseId: f.warehouseId },
      );
      expect(gated.ok).toBe(true);
      if (!gated.ok) return;
      const drift = gated.report.findings.find(
        (x) => x.code === "ON_HAND_VS_MOVEMENTS" && x.skuId === f.skuId,
      );
      expect(drift).toBeTruthy();
      expect(drift?.actual).toBe(99);
      expect(drift?.expected).toBe(5);

      // Restore for cleanup hygiene (not a repair API).
      await prisma.inventoryBalance.update({
        where: {
          warehouseId_skuId: {
            warehouseId: f.warehouseId,
            skuId: f.skuId,
          },
        },
        data: { quantityOnHand: 5 },
      });
    },
    60_000,
  );

  it(
    "detects reserved without matching confirmed orders",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture(10);
      await prisma.inventoryBalance.update({
        where: {
          warehouseId_skuId: {
            warehouseId: f.warehouseId,
            skuId: f.skuId,
          },
        },
        data: { quantityReserved: 2 },
      });

      const report = await runInventoryIntegrityChecks({
        storeId: f.storeId,
        warehouseId: f.warehouseId,
        skipMovementChain: true,
      });
      expect(
        report.findings.some((fnd) => fnd.code === "RESERVED_VS_CONFIRMED_ORDERS"),
      ).toBe(true);

      await prisma.inventoryBalance.update({
        where: {
          warehouseId_skuId: {
            warehouseId: f.warehouseId,
            skuId: f.skuId,
          },
        },
        data: { quantityReserved: 0 },
      });
    },
    60_000,
  );

  it(
    "rejects cross-store warehouse filter",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const a = await createFixture(1);
      const b = await createFixture(1);
      const result = await checkInventoryIntegrity(
        { id: a.userId, role: "user" },
        a.storeId,
        { warehouseId: b.warehouseId },
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.status).toBe(404);
    },
    60_000,
  );
});
