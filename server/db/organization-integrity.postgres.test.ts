/**
 * Database-level organization integrity (migrations M3–M5) against real
 * Postgres. Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";
import { applyStockChange } from "@/server/inventory/apply-stock-change";
import { lockInventoryBalance } from "@/server/inventory/reserve-stock";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-integrity-${Date.now()}`;
const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

async function makeTenant() {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "Integrity Test" },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  const org = await prisma.organization.create({
    data: { name: `${tag}-org-${seq++}`, status: "active" },
    select: { id: true },
  });
  createdOrgIds.push(org.id);
  const store = await prisma.store.create({
    data: {
      organizationId: org.id,
      name: `${tag}-store-${seq++}`,
      createdById: user.id,
      warehouses: {
        create: [
          { organizationId: org.id, name: "Main", type: "main" },
          { organizationId: org.id, name: "Second", type: "main" },
        ],
      },
    },
    select: { id: true, warehouses: { select: { id: true }, orderBy: { name: "asc" } } },
  });
  const product = await prisma.product.create({
    data: {
      organizationId: org.id,
      name: `${tag}-product-${seq}`,
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
    },
    select: { id: true, sku: { select: { id: true } } },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: store.warehouses[0]!.id,
    secondWarehouseId: store.warehouses[1]!.id,
    productId: product.id,
    skuId: product.sku!.id,
  };
}

function rawInsertPrice(
  organizationId: string,
  storeId: string,
  skuId: string,
  unitPrice: number,
) {
  return prisma.$executeRaw`
    INSERT INTO "StoreSkuSellPrice" ("id", "organizationId", "storeId", "skuId", "unitPrice", "updatedAt")
    VALUES (${`${tag}-price-${seq++}`}, ${organizationId}, ${storeId}, ${skuId}, ${new Prisma.Decimal(unitPrice)}, now())`;
}

function rawInsertConfig(organizationId: string, productId: string, storeId: string) {
  return prisma.$executeRaw`
    INSERT INTO "ProductStoreConfiguration" ("id", "organizationId", "productId", "storeId", "updatedAt")
    VALUES (${`${tag}-psc-${seq++}`}, ${organizationId}, ${productId}, ${storeId}, now())`;
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT "organizationId" FROM "StoreSkuSellPrice" LIMIT 1`;
  } catch {
    dbUnavailable = true;
  }
}, 15_000);

afterAll(async () => {
  if (dbUnavailable || createdOrgIds.length === 0) return;
  const inOrgs = { in: createdOrgIds };
  await prisma.stockMovement.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.inventoryBalance.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.storeSkuSellPrice.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.productStoreConfiguration.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.warehouse.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organization.deleteMany({ where: { id: inOrgs } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}, 30_000);

describe("ProductStoreConfiguration organization FKs (M3)", () => {
  it("accepts a product and store from the same organization", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    await expect(rawInsertConfig(a.organizationId, a.productId, a.storeId)).resolves.toBe(1);
  });

  it("rejects a product from another organization, whichever org is claimed", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    const b = await makeTenant();
    await expect(rawInsertConfig(a.organizationId, b.productId, a.storeId)).rejects.toThrow(
      /ProductStoreConfiguration_productId_organizationId_fkey/,
    );
    await expect(rawInsertConfig(b.organizationId, b.productId, a.storeId)).rejects.toThrow(
      /ProductStoreConfiguration_storeId_organizationId_fkey/,
    );
  });
});

describe("operational writes carry the store organization (M5)", () => {
  it("applyStockChange writes organizationId on the new balance and the movement", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    const result = await prisma.$transaction((tx) =>
      applyStockChange(tx, {
        warehouseId: a.warehouseId,
        skuId: a.skuId,
        movementType: "OPENING_STOCK",
        quantityDelta: 7,
        createdById: a.userId,
      }),
    );
    expect(result.quantityAfter).toBe(7);
    const balance = await prisma.inventoryBalance.findUniqueOrThrow({
      where: { id: result.balanceId },
    });
    const movement = await prisma.stockMovement.findUniqueOrThrow({
      where: { id: result.movementId },
    });
    expect(balance.organizationId).toBe(a.organizationId);
    expect(movement.organizationId).toBe(a.organizationId);
  });

  it("lockInventoryBalance writes organizationId on a newly created balance", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    const locked = await prisma.$transaction((tx) =>
      lockInventoryBalance(tx, a.secondWarehouseId, a.skuId),
    );
    const balance = await prisma.inventoryBalance.findUniqueOrThrow({
      where: { id: locked.id },
    });
    expect(balance.organizationId).toBe(a.organizationId);
  });
});

describe("Product isStockable matches type (M8b)", () => {
  it("rejects isStockable that contradicts type", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    await expect(
      prisma.product.create({
        data: { organizationId: a.organizationId, name: `${tag}-svc`, type: "non_stocked" },
      }),
    ).rejects.toThrow(/Product_isStockable_matches_type/);
    await expect(
      prisma.product.update({ where: { id: a.productId }, data: { isStockable: false } }),
    ).rejects.toThrow(/Product_isStockable_matches_type/);
    await expect(
      prisma.product.create({
        data: {
          organizationId: a.organizationId,
          name: `${tag}-svc-ok`,
          type: "non_stocked",
          isStockable: false,
        },
      }),
    ).resolves.toMatchObject({ isStockable: false });
  });
});

describe("StoreSkuSellPrice organization FKs and positive CHECK (M4)", () => {
  it("accepts a positive price for a SKU and store from the same organization", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    await expect(rawInsertPrice(a.organizationId, a.storeId, a.skuId, 9.5)).resolves.toBe(1);
  });

  it("rejects a SKU from another organization", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    const b = await makeTenant();
    await expect(rawInsertPrice(a.organizationId, a.storeId, b.skuId, 1)).rejects.toThrow(
      /StoreSkuSellPrice_skuId_organizationId_fkey/,
    );
    await expect(rawInsertPrice(b.organizationId, a.storeId, b.skuId, 1)).rejects.toThrow(
      /StoreSkuSellPrice_storeId_organizationId_fkey/,
    );
  });

  it("rejects zero and negative prices", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await makeTenant();
    await expect(rawInsertPrice(a.organizationId, a.storeId, a.skuId, 0)).rejects.toThrow(
      /StoreSkuSellPrice_unitPrice_positive/,
    );
    await expect(rawInsertPrice(a.organizationId, a.storeId, a.skuId, -1)).rejects.toThrow(
      /StoreSkuSellPrice_unitPrice_positive/,
    );
  });
});
