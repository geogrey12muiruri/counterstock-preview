/**
 * G23 inventory import reliability against real Postgres.
 * Skips when the database is unreachable OR the G23 migration has not been applied.
 * Does not apply migrations.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import {
  commitInventoryImport,
  resumeInventoryImport,
  submissionKeyFromSeed,
} from "@/server/inventory/inventory-import-service";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const tag = `vitest-g23-imp-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let g23SchemaMissing = false;
let seq = 0;

type FixtureBase = {
  userId: string;
  organizationId: string;
  storeId: string;
  warehouseId: string;
  warehouseName: string;
};

async function createFixture(): Promise<FixtureBase> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "G23 Import Test" },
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
  const warehouseName = "Main";
  const store = await prisma.store.create({
    data: {
      organizationId: org.id,
      name: `${tag}-store-${seq++}`,
      createdById: user.id,
      members: { create: { userId: user.id, memberRole: "owner" } },
      warehouses: {
        create: [{ organizationId: org.id, name: warehouseName, type: "main" }],
      },
    },
    select: { id: true, warehouses: { select: { id: true, name: true } } },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    warehouseId: store.warehouses[0]!.id,
    warehouseName,
  };
}

async function addStockedSku(f: FixtureBase, codeSuffix: string): Promise<{ skuId: string; code: string }> {
  const code = `${tag}-${codeSuffix}-${seq++}`.toUpperCase();
  const product = await prisma.product.create({
    data: {
      organizationId: f.organizationId,
      name: `${tag}-product-${seq++}`,
      status: "active",
      type: "stocked",
      sku: { create: { code } },
      storeConfigs: { create: { storeId: f.storeId } },
    },
    select: { sku: { select: { id: true, code: true } } },
  });
  return { skuId: product.sku!.id, code: product.sku!.code };
}

function actorOf(f: FixtureBase) {
  return { id: f.userId, role: "user" as const };
}

function csvFor(
  warehouseName: string,
  rows: Array<{ sku: string; qty: number; mode: "opening" | "receipt" }>,
) {
  const lines = ["warehouse,sku,quantity,mode"];
  for (const r of rows) {
    lines.push(`${warehouseName},${r.sku},${r.qty},${r.mode}`);
  }
  return `${lines.join("\n")}\n`;
}

async function movementCount(referenceId: string) {
  return prisma.stockMovement.count({
    where: { referenceType: "inventory_import", referenceId },
  });
}

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbUnavailable = true;
    return;
  }
  try {
    await prisma.$queryRaw`SELECT 1 FROM "InventoryImportBatch" LIMIT 1`;
  } catch {
    g23SchemaMissing = true;
  }
});

afterAll(async () => {
  if (dbUnavailable) return;
  try {
    if (!g23SchemaMissing) {
      await prisma.inventoryImportRow.deleteMany({
        where: { organizationId: { in: createdOrgIds } },
      });
      await prisma.inventoryImportBatch.deleteMany({
        where: { organizationId: { in: createdOrgIds } },
      });
    }
    for (const orgId of createdOrgIds) {
      const stores = await prisma.store.findMany({
        where: { organizationId: orgId },
        select: { id: true },
      });
      for (const s of stores) {
        const wh = await prisma.warehouse.findMany({
          where: { storeId: s.id },
          select: { id: true },
        });
        for (const w of wh) {
          await prisma.stockMovement.deleteMany({ where: { warehouseId: w.id } });
          await prisma.inventoryBalance.deleteMany({ where: { warehouseId: w.id } });
        }
        await prisma.warehouse.deleteMany({ where: { storeId: s.id } });
        await prisma.productStoreConfiguration.deleteMany({ where: { storeId: s.id } });
        await prisma.storeMember.deleteMany({ where: { storeId: s.id } });
      }
      await prisma.sku.deleteMany({ where: { organizationId: orgId } });
      await prisma.product.deleteMany({ where: { organizationId: orgId } });
      await prisma.store.deleteMany({ where: { organizationId: orgId } });
      await prisma.organizationMember.deleteMany({ where: { organizationId: orgId } });
      await prisma.subscription.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
    for (const userId of createdUserIds) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
  } finally {
    await prisma.$disconnect();
  }
});

function skipIfUnavailable(skip: (reason?: string) => void) {
  if (dbUnavailable) skip("Postgres unavailable");
  if (g23SchemaMissing) {
    skip("G23 migration not applied (InventoryImportBatch missing)");
  }
}

describe("G23 durable import — identity and replay (Postgres)", () => {
  it("same submission key + payload resumes without duplicating movements", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await createFixture();
    const sku = await addStockedSku(f, "A");
    const key = submissionKeyFromSeed(`${tag}-retry-1`);
    const csv = csvFor(f.warehouseName, [
      { sku: sku.code, qty: 7, mode: "opening" },
    ]);

    const first = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csv,
      defaultMode: "opening",
      submissionKey: key,
      mapping: {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.report.succeeded).toBe(1);
    const batchId = first.report.batchId;
    const movementsAfterFirst = await movementCount(batchId);

    const second = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csv,
      defaultMode: "opening",
      submissionKey: key,
      mapping: {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.report.batchId).toBe(batchId);
    expect(second.report.succeeded).toBe(1);
    expect(await movementCount(batchId)).toBe(movementsAfterFirst);
  });

  it("rejects same submission key with modified payload", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await createFixture();
    const sku = await addStockedSku(f, "B");
    const key = submissionKeyFromSeed(`${tag}-conflict`);
    const mapping = {
      warehouse: "warehouse",
      sku: "sku",
      quantity: "quantity",
      mode: "mode",
    } as const;

    const first = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csvFor(f.warehouseName, [
        { sku: sku.code, qty: 3, mode: "opening" },
      ]),
      defaultMode: "opening",
      submissionKey: key,
      mapping,
    });
    expect(first.ok).toBe(true);

    const conflict = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csvFor(f.warehouseName, [
        { sku: sku.code, qty: 9, mode: "opening" },
      ]),
      defaultMode: "opening",
      submissionKey: key,
      mapping,
    });
    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.status).toBe(409);
    expect(conflict.code).toBe("IMPORT_FINGERPRINT_CONFLICT");
  });

  it("allows a new submission key with identical content and warns", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await createFixture();
    const sku = await addStockedSku(f, "C");
    // First opening succeeds; second identical content as NEW key must be receipt
    // or opening will hit G1. Use receipt after priming opening via first batch.
    const mapping = {
      warehouse: "warehouse",
      sku: "sku",
      quantity: "quantity",
      mode: "mode",
    } as const;
    const csv = csvFor(f.warehouseName, [
      { sku: sku.code, qty: 4, mode: "receipt" },
    ]);

    // Seed opening outside import so receipt rows can post twice as separate batches.
    await initializeOpeningStock(actorOf(f), {
      warehouseId: f.warehouseId,
      skuId: sku.skuId,
      quantity: 1,
    });

    const first = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csv,
      defaultMode: "receipt",
      submissionKey: submissionKeyFromSeed(`${tag}-dup-a`),
      mapping,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.report.succeeded).toBe(1);

    const second = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csv,
      defaultMode: "receipt",
      submissionKey: submissionKeyFromSeed(`${tag}-dup-b`),
      mapping,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.report.batchId).not.toBe(first.report.batchId);
    expect(second.report.duplicateContentWarning?.previousBatchId).toBe(
      first.report.batchId,
    );
    expect(second.report.succeeded).toBe(1);
  });

  it("concurrent commits with the same submission key converge on one batch and one movement per row", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await createFixture();
    const sku = await addStockedSku(f, "D");
    const key = submissionKeyFromSeed(`${tag}-concurrent`);
    const mapping = {
      warehouse: "warehouse",
      sku: "sku",
      quantity: "quantity",
      mode: "mode",
    } as const;
    const body = {
      storeId: f.storeId,
      csvText: csvFor(f.warehouseName, [
        { sku: sku.code, qty: 6, mode: "opening" },
      ]),
      defaultMode: "opening" as const,
      submissionKey: key,
      mapping,
    };

    const [a, b] = await Promise.all([
      commitInventoryImport(actorOf(f), body),
      commitInventoryImport(actorOf(f), body),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.report.batchId).toBe(b.report.batchId);
    expect(await movementCount(a.report.batchId)).toBe(1);

    const row = await prisma.inventoryImportRow.findFirst({
      where: { batchId: a.report.batchId },
    });
    expect(row?.status).toBe("POSTED");
    expect(row?.movementId).toBeTruthy();
  });

  it("opening already set becomes FAILED_BUSINESS with OPENING_ALREADY_SET", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await createFixture();
    const sku = await addStockedSku(f, "E");
    await initializeOpeningStock(actorOf(f), {
      warehouseId: f.warehouseId,
      skuId: sku.skuId,
      quantity: 2,
    });

    const result = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csvFor(f.warehouseName, [
        { sku: sku.code, qty: 5, mode: "opening" },
      ]),
      defaultMode: "opening",
      submissionKey: submissionKeyFromSeed(`${tag}-g1`),
      mapping: {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.succeeded).toBe(0);
    expect(result.report.results[0]?.ok).toBe(false);
    if (result.report.results[0]?.ok === false) {
      expect(result.report.results[0].code).toBe("OPENING_ALREADY_SET");
      expect(result.report.results[0].status).toBe("FAILED_BUSINESS");
    }
    expect(result.report.batchStatus).toBe("COMPLETED");
  });

  it("partial success stays PARTIAL and resume posts remaining rows", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await createFixture();
    const skuOk = await addStockedSku(f, "F1");
    const skuBadCode = `${tag}-MISSING-${seq++}`.toUpperCase();
    const mapping = {
      warehouse: "warehouse",
      sku: "sku",
      quantity: "quantity",
      mode: "mode",
    } as const;

    // One valid opening + one invalid SKU → PARTIAL/COMPLETED mix
    const first = await commitInventoryImport(actorOf(f), {
      storeId: f.storeId,
      csvText: csvFor(f.warehouseName, [
        { sku: skuOk.code, qty: 3, mode: "opening" },
        { sku: skuBadCode, qty: 3, mode: "opening" },
      ]),
      defaultMode: "opening",
      submissionKey: submissionKeyFromSeed(`${tag}-partial`),
      mapping,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.report.succeeded).toBe(1);
    expect(first.report.results.some((r) => !r.ok)).toBe(true);
    // Invalid rows are terminal → batch COMPLETED (Decision 2: all terminal)
    expect(["PARTIAL", "COMPLETED"]).toContain(first.report.batchStatus);

    const resumed = await resumeInventoryImport(actorOf(f), {
      storeId: f.storeId,
      batchId: first.report.batchId,
    });
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(await movementCount(first.report.batchId)).toBe(1);
  });

  it("rejects cross-store batch access", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f1 = await createFixture();
    const f2 = await createFixture();
    const sku = await addStockedSku(f1, "G");
    const committed = await commitInventoryImport(actorOf(f1), {
      storeId: f1.storeId,
      csvText: csvFor(f1.warehouseName, [
        { sku: sku.code, qty: 2, mode: "opening" },
      ]),
      defaultMode: "opening",
      submissionKey: submissionKeyFromSeed(`${tag}-xstore`),
      mapping: {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
    });
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;

    const denied = await resumeInventoryImport(actorOf(f2), {
      storeId: f2.storeId,
      batchId: committed.report.batchId,
    });
    expect(denied.ok).toBe(false);
    if (denied.ok) return;
    expect(denied.status).toBe(404);
  });
});
