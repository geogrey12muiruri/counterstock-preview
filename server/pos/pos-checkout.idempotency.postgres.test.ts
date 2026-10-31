/**
 * Concurrent POS idempotency against real Postgres.
 *
 * Default (`npm test`): if the database is unreachable, each case is explicitly
 * skipped (NOT RUN) — never a silent pass.
 * Required mode (`npm run test:pos:pg` / REQUIRE_POS_PG=1): missing DB fails.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import { prisma } from "@/server/db/client";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";
import { completePosSale } from "@/server/pos/pos-checkout";

process.env.DATABASE_URL ??=
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

const requirePg =
  process.env.REQUIRE_POS_PG === "1" || process.env.REQUIRE_POS_PG === "true";

const tag = `vitest-pos-idem-${Date.now()}`;
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
let dbUnavailable = false;
let seq = 0;

async function setup() {
  const user = await prisma.user.create({
    data: { email: `${tag}-${seq++}@example.test`, name: "POS Idem" },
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
    data: {
      organizationId: org.id,
      userId: user.id,
      role: "OWNER",
    },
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

  const warehouseId = store.warehouses[0]!.id;

  const product = await prisma.product.create({
    data: {
      organizationId: org.id,
      name: `${tag}-product-${seq++}`,
      status: "active",
      type: "stocked",
      isSellable: true,
      sku: { create: { code: `${tag}-SKU-${seq++}`.toUpperCase() } },
      storeConfigs: {
        create: {
          storeId: store.id,
          enabled: true,
          salesEnabled: true,
        },
      },
    },
    select: { sku: { select: { id: true } } },
  });
  const skuId = product.sku!.id;

  await prisma.storeSkuSellPrice.create({
    data: {
      organizationId: org.id,
      storeId: store.id,
      skuId,
      unitPrice: 40,
    },
  });

  const actor = { id: user.id, role: "user" as const };
  const opened = await initializeOpeningStock(actor, {
    warehouseId,
    skuId,
    quantity: 100,
  });
  if (!opened.ok) throw new Error(opened.error);

  return { actor, storeId: store.id, warehouseId, skuId };
}

describe("POS checkout idempotency (postgres)", () => {
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (err) {
      dbUnavailable = true;
      if (requirePg) {
        throw new Error(
          `REQUIRE_POS_PG=1 but PostgreSQL is unavailable (${
            err instanceof Error ? err.message : String(err)
          }). Start the DB or unset REQUIRE_POS_PG for optional local runs.`,
        );
      }
    }
  });

  afterAll(async () => {
    // Leave fixture rows; cascade cleanup is not required for CI isolation here.
    void createdOrgIds;
    void createdUserIds;
  });

  it("concurrent same-key checkouts create one sale and one SALE movement set", async ({
    skip,
  }) => {
    if (dbUnavailable) {
      skip();
      return;
    }

    const f = await setup();
    const key = `idem-${tag}-concurrent`;
    const body = {
      warehouseId: f.warehouseId,
      lines: [{ skuId: f.skuId, quantity: 2 }],
      paymentMethod: "CASH" as const,
      amountTendered: 80,
      discountAmount: 0,
      idempotencyKey: key,
    };

    const [a, b] = await Promise.all([
      completePosSale(f.actor, f.storeId, body),
      completePosSale(f.actor, f.storeId, body),
    ]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.orderId).toBe(b.orderId);
    expect(a.receiptNumber).toBe(b.receiptNumber);

    const orders = await prisma.salesOrder.count({
      where: { storeId: f.storeId, idempotencyKey: key },
    });
    expect(orders).toBe(1);

    const movements = await prisma.stockMovement.count({
      where: {
        referenceType: "sales_order",
        referenceId: a.orderId,
        movementType: "SALE",
      },
    });
    expect(movements).toBe(1);
  });

  it("same key with different payload returns conflict without a second sale", async ({
    skip,
  }) => {
    if (dbUnavailable) {
      skip();
      return;
    }

    const f = await setup();
    const key = `idem-${tag}-conflict`;
    const first = await completePosSale(f.actor, f.storeId, {
      warehouseId: f.warehouseId,
      lines: [{ skuId: f.skuId, quantity: 1 }],
      paymentMethod: "CASH",
      amountTendered: 40,
      discountAmount: 0,
      idempotencyKey: key,
    });
    expect(first.ok).toBe(true);

    const second = await completePosSale(f.actor, f.storeId, {
      warehouseId: f.warehouseId,
      lines: [{ skuId: f.skuId, quantity: 3 }],
      paymentMethod: "CASH",
      amountTendered: 120,
      discountAmount: 0,
      idempotencyKey: key,
    });
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.code).toBe("IDEMPOTENCY_KEY_REUSE");

    const orders = await prisma.salesOrder.count({
      where: { storeId: f.storeId, idempotencyKey: key },
    });
    expect(orders).toBe(1);
  });
});
