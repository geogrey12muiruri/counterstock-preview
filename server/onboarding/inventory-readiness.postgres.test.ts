/**
 * Milestone B inventory readiness against real Postgres.
 * Skips when DB unreachable or G23 import tables are missing.
 * Does not apply migrations. Forces local Docker — never Neon/.env remotes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  InventoryImportBatchStatus,
  InventoryImportMode,
  InventoryImportRowStatus,
  ProductStatus,
} from "@prisma/client";

const LOCAL_DATABASE_URL =
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

vi.hoisted(() => {
  process.env.DATABASE_URL =
    "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => undefined,
  })),
}));

import { prisma } from "@/server/db/client";
import {
  assessInventoryReadiness,
  INVENTORY_IMPORT_REFERENCE_TYPE,
} from "@/server/onboarding/inventory-readiness";
import { getStoreSetupChecklist } from "@/server/onboarding/setup-checklist";
import { loadOnboardingStockContext } from "@/server/onboarding/stock-step";

process.env.DATABASE_URL = LOCAL_DATABASE_URL;

// Local Docker fixtures are slower than unit mocks.
vi.setConfig({ testTimeout: 30_000 });

const tag = `vitest-msb-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let g23SchemaMissing = false;
let seq = 0;

type Fixture = {
  userId: string;
  organizationId: string;
  storeId: string;
  mainWarehouseId: string;
};

async function makeFixture(): Promise<Fixture> {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "MSB Ready" },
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
        create: {
          organizationId: org.id,
          name: "Main warehouse",
          type: "main",
          status: "active",
        },
      },
    },
    select: { id: true, warehouses: { select: { id: true } } },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    storeId: store.id,
    mainWarehouseId: store.warehouses[0]!.id,
  };
}

async function makeProduct(
  f: Fixture,
  opts: { status?: ProductStatus; enabled?: boolean } = {},
) {
  const product = await prisma.product.create({
    data: {
      organizationId: f.organizationId,
      name: `${tag}-product-${seq}`,
      status: opts.status ?? "active",
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
    },
    select: { id: true, sku: { select: { id: true } } },
  });
  await prisma.productStoreConfiguration.create({
    data: {
      organizationId: f.organizationId,
      productId: product.id,
      storeId: f.storeId,
      enabled: opts.enabled ?? true,
    },
  });
  return { productId: product.id, skuId: product.sku!.id };
}

async function addSatellite(f: Fixture) {
  return prisma.warehouse.create({
    data: {
      organizationId: f.organizationId,
      storeId: f.storeId,
      name: `${tag}-sat-${seq++}`,
      type: "satellite",
      status: "active",
    },
    select: { id: true },
  });
}

async function directOpening(
  f: Fixture,
  warehouseId: string,
  skuId: string,
  referenceType: string | null = null,
) {
  return prisma.stockMovement.create({
    data: {
      organizationId: f.organizationId,
      warehouseId,
      skuId,
      createdById: f.userId,
      movementType: "OPENING_STOCK",
      quantityDelta: 5,
      quantityBefore: 0,
      quantityAfter: 5,
      referenceType,
    },
    select: { id: true },
  });
}

async function seedImportOpening(opts: {
  f: Fixture;
  warehouseId: string;
  skuId: string;
  batchStatus: InventoryImportBatchStatus;
  mode?: InventoryImportMode;
  rowStatus?: InventoryImportRowStatus;
  /** When false, POSTED row has null movementId (broken link). */
  linkMovement?: boolean;
  /** Stamp movement referenceId to a different batch id. */
  breakReferenceId?: boolean;
}) {
  const mode = opts.mode ?? "opening";
  const rowStatus = opts.rowStatus ?? "POSTED";
  const linkMovement = opts.linkMovement ?? true;

  const batch = await prisma.inventoryImportBatch.create({
    data: {
      organizationId: opts.f.organizationId,
      storeId: opts.f.storeId,
      createdById: opts.f.userId,
      submissionKey: `${tag}-sub-${seq++}`,
      defaultMode: mode,
      fingerprint: `${tag}-fp-${seq++}`,
      status: opts.batchStatus,
      payloadExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      completedAt: opts.batchStatus === "COMPLETED" ? new Date() : null,
    },
    select: { id: true },
  });

  let movementId: string | null = null;
  if (rowStatus === "POSTED" && linkMovement && mode === "opening") {
    const mov = await prisma.stockMovement.create({
      data: {
        organizationId: opts.f.organizationId,
        warehouseId: opts.warehouseId,
        skuId: opts.skuId,
        createdById: opts.f.userId,
        movementType: "OPENING_STOCK",
        quantityDelta: 4,
        quantityBefore: 0,
        quantityAfter: 4,
        referenceType: INVENTORY_IMPORT_REFERENCE_TYPE,
        referenceId: opts.breakReferenceId ? "not-a-real-batch" : batch.id,
      },
      select: { id: true },
    });
    movementId = mov.id;
  } else if (rowStatus === "POSTED" && linkMovement && mode === "receipt") {
    const mov = await prisma.stockMovement.create({
      data: {
        organizationId: opts.f.organizationId,
        warehouseId: opts.warehouseId,
        skuId: opts.skuId,
        createdById: opts.f.userId,
        movementType: "RECEIPT",
        quantityDelta: 4,
        quantityBefore: 0,
        quantityAfter: 4,
        referenceType: INVENTORY_IMPORT_REFERENCE_TYPE,
        referenceId: batch.id,
      },
      select: { id: true },
    });
    movementId = mov.id;
  }

  await prisma.inventoryImportRow.create({
    data: {
      batchId: batch.id,
      organizationId: opts.f.organizationId,
      storeId: opts.f.storeId,
      rowKey: `${opts.warehouseId}::${opts.skuId}`,
      sourceRowNumber: 1,
      warehouseText: "Main",
      skuText: "SKU",
      quantity: 4,
      mode,
      warehouseId: opts.warehouseId,
      skuId: opts.skuId,
      status: rowStatus,
      movementId: linkMovement ? movementId : null,
      postedAt: rowStatus === "POSTED" ? new Date() : null,
    },
  });

  return { batchId: batch.id, movementId };
}

beforeAll(async () => {
  process.env.DATABASE_URL = LOCAL_DATABASE_URL;
  const g = globalThis as unknown as {
    prisma?: { $disconnect: () => Promise<void> };
  };
  if (g.prisma) {
    await g.prisma.$disconnect().catch(() => undefined);
    delete g.prisma;
  }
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
}, 15_000);

afterAll(async () => {
  if (dbUnavailable || createdOrgIds.length === 0) return;
  const inOrgs = { in: createdOrgIds };
  try {
    if (!g23SchemaMissing) {
      await prisma.inventoryImportRow.deleteMany({
        where: { organizationId: inOrgs },
      });
      await prisma.inventoryImportBatch.deleteMany({
        where: { organizationId: inOrgs },
      });
    }
    await prisma.stockMovement.deleteMany({
      where: { warehouse: { store: { organizationId: inOrgs } } },
    });
    await prisma.productStoreConfiguration.deleteMany({
      where: { store: { organizationId: inOrgs } },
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
    await prisma.subscription.deleteMany({
      where: { organizationId: inOrgs },
    });
    await prisma.organization.deleteMany({ where: { id: inOrgs } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  } catch {
    // Best-effort cleanup; do not fail the suite on teardown races.
  }
}, 60_000);

function skipIfUnavailable(
  skip: (reason?: string) => void,
  needG23 = false,
) {
  if (dbUnavailable) skip("database unavailable");
  if (needG23 && g23SchemaMissing) {
    skip("G23 InventoryImportBatch schema not applied locally");
  }
}

describe("Milestone B — active Main warehouse (Postgres)", () => {
  it("1. active Main + enabled product + direct opening → ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await directOpening(f, f.mainWarehouseId, skuId);
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.ready).toBe(true);
    expect(r.satisfiedBy).toBe("direct_opening");
  });

  it("2. opening only in another active warehouse → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    const sat = await addSatellite(f);
    await directOpening(f, sat.id, skuId);
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.ready).toBe(false);
    expect(r.hasActiveMainWarehouse).toBe(true);
  });

  it("3. opening only in an inactive Main warehouse → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await directOpening(f, f.mainWarehouseId, skuId);
    await prisma.warehouse.update({
      where: { id: f.mainWarehouseId },
      data: { status: "inactive" },
    });
    // Keep a satellite active so the store still has a warehouse.
    await addSatellite(f);
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.hasActiveMainWarehouse).toBe(false);
    expect(r.ready).toBe(false);
  });

  it("4. no active Main warehouse → not ready", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    await makeProduct(f);
    await prisma.warehouse.update({
      where: { id: f.mainWarehouseId },
      data: { status: "inactive" },
    });
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.hasActiveMainWarehouse).toBe(false);
    expect(r.ready).toBe(false);
  });

  it("5. Main exists but no qualifying opening → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    await makeProduct(f);
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.hasActiveMainWarehouse).toBe(true);
    expect(r.hasEnabledActiveProduct).toBe(true);
    expect(r.ready).toBe(false);
  });
});

describe("Milestone B — product eligibility (Postgres)", () => {
  it("6. opening for enabled active product → ready", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f, { status: "active", enabled: true });
    await directOpening(f, f.mainWarehouseId, skuId);
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(true);
  });

  it("7. opening for product not enabled for store → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    // Separate enabled product so hasEnabledActiveProduct can be true while
    // the opening SKU itself is ineligible — still not ready.
    await makeProduct(f);
    const disabled = await makeProduct(f, { enabled: false });
    await directOpening(f, f.mainWarehouseId, disabled.skuId);
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.hasEnabledActiveProduct).toBe(true);
    expect(r.ready).toBe(false);
  });

  it("8. opening for inactive product → not ready", async ({ skip }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    await makeProduct(f); // keeps hasEnabledActiveProduct true
    const inactive = await makeProduct(f, { status: "inactive", enabled: true });
    await directOpening(f, f.mainWarehouseId, inactive.skuId);
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });

  it("9. opening for unrelated SKU (no store config) → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    await makeProduct(f);
    const orphan = await prisma.product.create({
      data: {
        organizationId: f.organizationId,
        name: `${tag}-orphan-${seq++}`,
        status: "active",
        sku: { create: { code: `${tag}-ORPH-${seq++}`.toUpperCase() } },
      },
      select: { sku: { select: { id: true } } },
    });
    await directOpening(f, f.mainWarehouseId, orphan.sku!.id);
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });
});

describe("Milestone B — import completion (Postgres)", () => {
  it("10. COMPLETED import + posted opening on Main → ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId,
      batchStatus: "COMPLETED",
    });
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.ready).toBe(true);
    expect(r.satisfiedBy).toBe("completed_import");
  });

  it("11. PARTIAL batch with posted opening on Main → not ready via import", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId,
      batchStatus: "PARTIAL",
    });
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.ready).toBe(false);
    expect(r.satisfiedBy).toBeNull();
  });

  it("12. incomplete (EXPIRED) batch with posted rows → not ready via import", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    // Schema has no FAILED batch status; EXPIRED is the durable incomplete form.
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId,
      batchStatus: "EXPIRED",
    });
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });

  it.for<InventoryImportBatchStatus>(["STAGED", "PROCESSING"])(
    "13. %s batch → not ready",
    async (status, { skip }) => {
      skipIfUnavailable(skip, true);
      const f = await makeFixture();
      const { skuId } = await makeProduct(f);
      await seedImportOpening({
        f,
        warehouseId: f.mainWarehouseId,
        skuId,
        batchStatus: status,
        rowStatus: "PENDING",
        linkMovement: false,
      });
      expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
    },
  );

  it("14. COMPLETED batch with only receipt rows → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId,
      batchStatus: "COMPLETED",
      mode: "receipt",
    });
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });

  it("15. COMPLETED opening rows only on another warehouse → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    const sat = await addSatellite(f);
    await seedImportOpening({
      f,
      warehouseId: sat.id,
      skuId,
      batchStatus: "COMPLETED",
    });
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });

  it("16. COMPLETED batch with broken movement relationship → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId,
      batchStatus: "COMPLETED",
      breakReferenceId: true,
    });
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });

  it("16b. COMPLETED posted row with null movementId → not ready", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId,
      batchStatus: "COMPLETED",
      linkMovement: false,
    });
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
  });

  it("17. PARTIAL import + independent direct opening → ready via direct", async ({
    skip,
  }) => {
    skipIfUnavailable(skip, true);
    const f = await makeFixture();
    const a = await makeProduct(f);
    const b = await makeProduct(f);
    await seedImportOpening({
      f,
      warehouseId: f.mainWarehouseId,
      skuId: a.skuId,
      batchStatus: "PARTIAL",
    });
    await directOpening(f, f.mainWarehouseId, b.skuId);
    const r = await assessInventoryReadiness(f.storeId);
    expect(r.ready).toBe(true);
    expect(r.satisfiedBy).toBe("direct_opening");
  });
});

describe("Milestone B — consistency / regression (Postgres)", () => {
  it("18. Ready context and setup checklist agree on readiness", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    const { skuId } = await makeProduct(f);

    const beforeReady = await assessInventoryReadiness(f.storeId);
    const beforeCtx = await loadOnboardingStockContext(
      f.storeId,
      f.organizationId,
    );
    const beforeChecklist = await getStoreSetupChecklist(f.storeId);
    expect(beforeReady.ready).toBe(false);
    expect(beforeCtx?.hasOpeningStock).toBe(false);
    expect(beforeChecklist.steps.find((s) => s.id === "stock")?.done).toBe(
      false,
    );

    await directOpening(f, f.mainWarehouseId, skuId);

    const afterReady = await assessInventoryReadiness(f.storeId);
    const afterCtx = await loadOnboardingStockContext(
      f.storeId,
      f.organizationId,
    );
    const afterChecklist = await getStoreSetupChecklist(f.storeId);
    expect(afterReady.ready).toBe(true);
    expect(afterCtx?.hasOpeningStock).toBe(true);
    expect(afterChecklist.steps.find((s) => s.id === "stock")?.done).toBe(
      true,
    );
  });

  it("19/20. skip cookie is irrelevant to assessInventoryReadiness", async ({
    skip,
  }) => {
    skipIfUnavailable(skip);
    const f = await makeFixture();
    await makeProduct(f);
    // Cookie mocked as absent; readiness is DB-only — no openings → not ready.
    expect((await assessInventoryReadiness(f.storeId)).ready).toBe(false);
    const ctx = await loadOnboardingStockContext(f.storeId, f.organizationId);
    expect(ctx?.hasOpeningStock).toBe(false);
    expect(ctx?.stockSkipped).toBe(false);
  });
});
