/**
 * Slice 3 — first-product orchestration against real Postgres rows
 * (integration). Skips when the database is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { OrganizationMemberRole } from "@prisma/client";

const cookieHints = vi.hoisted(() => ({
  organization: null as string | null,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "bkg_current_organization" && cookieHints.organization
        ? { value: cookieHints.organization }
        : undefined,
  })),
}));

import { prisma } from "@/server/db/client";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";
import { generateSkuCodeFromName } from "@/server/catalogue/sku-normalize";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";
import { createFirstProductForOnboarding } from "@/server/onboarding/first-product";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-fp-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

async function makeUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "First Product Test" },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function makeOrg(): Promise<string> {
  const org = await prisma.organization.create({
    data: {
      name: `${tag}-org-${seq++}`,
      subscription: { create: { plan: "free", status: "active" } },
    },
    select: { id: true },
  });
  createdOrgIds.push(org.id);
  return org.id;
}

async function addMember(
  organizationId: string,
  userId: string,
  role: OrganizationMemberRole = "OWNER",
) {
  await prisma.organizationMember.create({
    data: { organizationId, userId, role },
  });
}

async function makeStore(organizationId: string, createdById: string) {
  const store = await prisma.store.create({
    data: {
      organizationId,
      name: `${tag}-store-${seq++}`,
      createdById,
      members: { create: { userId: createdById, memberRole: "owner" } },
      warehouses: { create: { organizationId, name: "Main warehouse", type: "main" } },
    },
    select: { id: true, warehouses: { select: { id: true } } },
  });
  return { storeId: store.id, warehouseId: store.warehouses[0]!.id };
}

/** Owner + organization + store with its main warehouse. */
async function ownedStore(role: OrganizationMemberRole = "OWNER") {
  const userId = await makeUser();
  const organizationId = await makeOrg();
  await addMember(organizationId, userId, role);
  const store = await makeStore(organizationId, userId);
  return { userId, organizationId, ...store };
}

function actor(id: string, organizationHint: string | null = null) {
  cookieHints.organization = organizationHint;
  return { id, role: "user" as const };
}

function productCount(organizationId: string) {
  return prisma.product.count({ where: { organizationId } });
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "StockMovement" LIMIT 1`;
  } catch {
    dbUnavailable = true;
  }
}, 15_000);

afterAll(async () => {
  if (dbUnavailable || createdOrgIds.length === 0) return;
  const inOrgs = { in: createdOrgIds };
  const inStores = { store: { organizationId: inOrgs } };
  await prisma.stockMovement.deleteMany({ where: { warehouse: inStores } });
  await prisma.inventoryBalance.deleteMany({ where: { warehouse: inStores } });
  await prisma.productStoreConfiguration.deleteMany({ where: inStores });
  await prisma.sku.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.product.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.warehouse.deleteMany({ where: inStores });
  await prisma.store.deleteMany({ where: { organizationId: inOrgs } });
  await prisma.organization.deleteMany({ where: { id: inOrgs } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}, 30_000);

describe("first-product orchestration (Postgres)", () => {
  it("OWNER: active product, enabled here, generated SKU, opening stock on warehouse A", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const b = await ownedStore();
    const name = `Coca Cola ${seq++}`;

    const result = await createFirstProductForOnboarding(actor(a.userId), a.storeId, {
      name,
      openingStockQuantity: 12,
    });
    expect(result).toMatchObject({
      ok: true,
      product: { status: "active", storeEnabled: true },
      openingStock: { status: "initialized", warehouseId: a.warehouseId, quantity: 12 },
    });
    if (!result.ok) return;

    const product = await prisma.product.findUniqueOrThrow({
      where: { id: result.product.id },
      include: { sku: true, storeConfigs: true },
    });
    expect(product.organizationId).toBe(a.organizationId);
    expect(product.status).toBe("active");
    expect(product.sku?.code).toBe(
      generateSkuCodeFromName(normalizeProductDisplayName(name)),
    );
    expect(product.storeConfigs).toEqual([
      expect.objectContaining({ storeId: a.storeId, enabled: true }),
    ]);

    const movements = await prisma.stockMovement.findMany({
      where: { skuId: product.sku!.id },
      include: { warehouse: { select: { storeId: true } } },
    });
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      movementType: "OPENING_STOCK",
      warehouseId: a.warehouseId,
      warehouse: { storeId: a.storeId },
    });
    expect(Number(movements[0]!.quantityDelta)).toBe(12);
    expect(
      await prisma.stockMovement.count({
        where: { warehouse: { store: { organizationId: b.organizationId } } },
      }),
    ).toBe(0);
  });

  it("ADMIN without stock → product active, stock skipped, no movements", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore("ADMIN");
    const result = await createFirstProductForOnboarding(actor(a.userId), a.storeId, {
      name: `Water ${seq++}`,
    });
    expect(result).toMatchObject({
      ok: true,
      product: { status: "active" },
      openingStock: { status: "skipped" },
    });
    expect(
      await prisma.stockMovement.count({ where: { warehouseId: a.warehouseId } }),
    ).toBe(0);
  });

  it("assigned OPERATOR → 403, nothing created", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const operatorId = await makeUser();
    await addMember(a.organizationId, operatorId, "OPERATOR");
    await prisma.storeMember.create({
      data: { storeId: a.storeId, userId: operatorId },
    });

    const result = await createFirstProductForOnboarding(actor(operatorId), a.storeId, {
      name: `Juice ${seq++}`,
      openingStockQuantity: 3,
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(await productCount(a.organizationId)).toBe(0);
  });

  it("foreign store → 404, nothing created in either organization", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const b = await ownedStore();
    const result = await createFirstProductForOnboarding(
      actor(b.userId, a.organizationId),
      a.storeId,
      { name: `Bread ${seq++}`, openingStockQuantity: 3 },
    );
    expect(result).toMatchObject({ ok: false, status: 404, code: "STORE_NOT_FOUND" });
    expect(await productCount(a.organizationId)).toBe(0);
    expect(await productCount(b.organizationId)).toBe(0);
  });

  it("unknown store → same 404 as a foreign store", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const result = await createFirstProductForOnboarding(actor(a.userId), `${tag}-missing`, {
      name: `Milk ${seq++}`,
    });
    expect(result).toMatchObject({ ok: false, status: 404, code: "STORE_NOT_FOUND" });
    expect(await productCount(a.organizationId)).toBe(0);
  });

  it("store A + organization cookie B (member of both) → product created in A only", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const orgB = await makeOrg();
    await addMember(orgB, a.userId, "OWNER");
    await makeStore(orgB, a.userId);

    const result = await createFirstProductForOnboarding(actor(a.userId, orgB), a.storeId, {
      name: `Sugar ${seq++}`,
      openingStockQuantity: 4,
    });
    expect(result).toMatchObject({
      ok: true,
      product: { status: "active" },
      openingStock: { status: "initialized", warehouseId: a.warehouseId },
    });
    expect(await productCount(a.organizationId)).toBe(1);
    expect(await productCount(orgB)).toBe(0);
  });

  it("explicit organizationId B for store A → 409 ORGANIZATION_MISMATCH, nothing created", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const orgB = await makeOrg();
    await addMember(orgB, a.userId, "OWNER");

    const result = await createFirstProductForOnboarding(actor(a.userId), a.storeId, {
      name: `Salt ${seq++}`,
      organizationId: orgB,
    });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: "ORGANIZATION_MISMATCH",
    });
    expect(await productCount(a.organizationId)).toBe(0);
    expect(await productCount(orgB)).toBe(0);
  });

  it("stock failure keeps one active, enabled product; retrying stock creates no duplicate", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    await prisma.warehouse.update({
      where: { id: a.warehouseId },
      data: { status: "inactive" },
    });
    const user = actor(a.userId);

    const result = await createFirstProductForOnboarding(user, a.storeId, {
      name: `Rice ${seq++}`,
      openingStockQuantity: 7,
    });
    expect(result).toMatchObject({
      ok: true,
      product: { status: "active", storeEnabled: true },
      openingStock: { status: "failed", warehouseId: null },
    });
    if (!result.ok) return;
    expect(await productCount(a.organizationId)).toBe(1);

    await prisma.warehouse.update({
      where: { id: a.warehouseId },
      data: { status: "active" },
    });
    const retry = await initializeOpeningStock(user, {
      warehouseId: a.warehouseId,
      skuId: result.product.skuId,
      quantity: 7,
    });
    expect(retry).toMatchObject({ ok: true, quantityAfter: 7 });
    expect(await productCount(a.organizationId)).toBe(1);
    expect(
      await prisma.stockMovement.count({
        where: { skuId: result.product.skuId, movementType: "OPENING_STOCK" },
      }),
    ).toBe(1);
  });

  it("opening stock cannot be retried against another organization's warehouse", async ({ skip }) => {
    if (dbUnavailable) skip();
    const a = await ownedStore();
    const b = await ownedStore();
    const result = await createFirstProductForOnboarding(actor(a.userId), a.storeId, {
      name: `Salt ${seq++}`,
    });
    if (!result.ok) throw new Error(result.error);

    const crossed = await initializeOpeningStock(actor(a.userId), {
      warehouseId: b.warehouseId,
      skuId: result.product.skuId,
      quantity: 5,
    });
    expect(crossed.ok).toBe(false);
    expect(
      await prisma.stockMovement.count({ where: { warehouseId: b.warehouseId } }),
    ).toBe(0);
  });
});
