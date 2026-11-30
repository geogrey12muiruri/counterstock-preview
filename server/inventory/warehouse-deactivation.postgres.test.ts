/**
 * G24 warehouse deactivation against real Postgres.
 * Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import { deleteWarehouse } from "@/server/inventory/warehouse-service";
import { assessWarehouseDeactivation } from "@/server/inventory/warehouse-deactivation";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-g24-wh-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

type Fixture = {
  userId: string;
  organizationId: string;
  storeId: string;
  warehouseId: string;
  spareWarehouseId: string;
};

async function createFixture(): Promise<Fixture> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "G24 WH Test" },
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
          { organizationId: org.id, name: "Primary", type: "main" },
          { organizationId: org.id, name: "Spare", type: "satellite" },
        ],
      },
    },
    select: {
      id: true,
      warehouses: { select: { id: true, name: true }, orderBy: { name: "asc" } },
    },
  });
  const primary = store.warehouses.find((w) => w.name === "Primary")!;
  const spare = store.warehouses.find((w) => w.name === "Spare")!;
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: primary.id,
    spareWarehouseId: spare.id,
  };
}

function actorOf(f: Fixture) {
  return { id: f.userId, role: "user" as const };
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
    await prisma.salesOrder.deleteMany({
      where: { store: { organizationId: inOrgs } },
    });
    await prisma.stockTransfer.deleteMany({
      where: { fromWarehouse: { store: { organizationId: inOrgs } } },
    });
    await prisma.purchaseOrder.deleteMany({
      where: { store: { organizationId: inOrgs } },
    });
    await prisma.inventoryBalance.deleteMany({
      where: { warehouse: { store: { organizationId: inOrgs } } },
    });
    await prisma.stockMovement.deleteMany({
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

describe("G24 warehouse deactivation (Postgres)", () => {
  it(
    "allows deactivation when only a spare active warehouse exists and no commitments",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture();
      const result = await deleteWarehouse(actorOf(f), f.warehouseId);
      expect(result).toMatchObject({
        ok: true,
        warehouse: { id: f.warehouseId, status: "inactive" },
      });
    },
    60_000,
  );

  it(
    "blocks deactivation while a confirmed sales order targets the warehouse",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture();
      // Header-only order is enough: G24 counts by warehouseId + status.
      await prisma.salesOrder.create({
        data: {
          storeId: f.storeId,
          warehouseId: f.warehouseId,
          status: "CONFIRMED",
          createdById: f.userId,
          confirmedById: f.userId,
          confirmedAt: new Date(),
        },
      });

      const assessment = await assessWarehouseDeactivation(f.warehouseId);
      expect(assessment.blockers).toContain("CONFIRMED_SALES_ORDERS");

      const result = await deleteWarehouse(actorOf(f), f.warehouseId);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.code).toBe("WAREHOUSE_HAS_OPEN_COMMITMENTS");
      expect(result.blockers).toContain("CONFIRMED_SALES_ORDERS");

      const still = await prisma.warehouse.findUnique({
        where: { id: f.warehouseId },
        select: { status: true },
      });
      expect(still?.status).toBe("active");
    },
    60_000,
  );

  it(
    "blocks deactivation while reserved quantity exists on the warehouse",
    async ({ skip }) => {
      if (dbUnavailable) skip();
      const f = await createFixture();
      const product = await prisma.product.create({
        data: {
          organizationId: f.organizationId,
          name: `${tag}-p-${seq++}`,
          status: "active",
          type: "stocked",
          sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
        },
        select: { sku: { select: { id: true } } },
      });
      await prisma.inventoryBalance.create({
        data: {
          warehouseId: f.warehouseId,
          skuId: product.sku!.id,
          quantityOnHand: 10,
          quantityReserved: 3,
        },
      });

      const result = await deleteWarehouse(actorOf(f), f.warehouseId);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.blockers).toContain("RESERVED_STOCK");
    },
    60_000,
  );
});
