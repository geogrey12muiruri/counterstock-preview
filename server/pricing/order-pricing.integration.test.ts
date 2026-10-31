import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

/**
 * Sales-order × pricing contract tests.
 * StoreSkuSellPrice defaults draft lines; SalesOrderLine.unitPrice is the snapshot.
 */

const {
  findUniquePrice,
  upsertPrice,
  findUniqueStore,
  findFirstSku,
  canInStoreMock,
} = vi.hoisted(() => ({
  findUniquePrice: vi.fn(),
  upsertPrice: vi.fn(),
  findUniqueStore: vi.fn(),
  findFirstSku: vi.fn(),
  canInStoreMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    storeSkuSellPrice: {
      findUnique: findUniquePrice,
      upsert: upsertPrice,
    },
    store: { findUnique: findUniqueStore },
    sku: { findFirst: findFirstSku },
    salesOrderLine: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

import { prisma } from "@/server/db/client";
import {
  resolveSellingPrice,
  setStoreSkuPrice,
} from "@/server/pricing/pricing-service";

const operator = { id: "op1", role: "user" };

describe("sales order pricing integration contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findFirstSku.mockResolvedValue({ id: "sku1" });
  });

  it("configured store price resolves as a draft-line default candidate", async () => {
    findUniquePrice.mockResolvedValue({
      id: "price1",
      storeId: "st1",
      skuId: "sku1",
      unitPrice: new Prisma.Decimal("42.5"),
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    });

    const resolved = await resolveSellingPrice(operator, "st1", "sku1");
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.unitPrice).toBe(42.5);
    // Draft create still accepts this as unitPrice (manual override allowed separately).
  });

  it("missing store price preserves manual entry (null default, no block)", async () => {
    findUniquePrice.mockResolvedValue(null);
    const resolved = await resolveSellingPrice(operator, "st1", "sku1");
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.unitPrice).toBeNull();
  });

  it("changing current store price does not touch sales order lines", async () => {
    upsertPrice.mockResolvedValue({
      id: "price1",
      storeId: "st1",
      skuId: "sku1",
      unitPrice: new Prisma.Decimal("99"),
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-03-01T00:00:00.000Z"),
    });

    const result = await setStoreSkuPrice(operator, {
      storeId: "st1",
      skuId: "sku1",
      unitPrice: 99,
    });
    expect(result.ok).toBe(true);
    expect(prisma.salesOrderLine.findMany).not.toHaveBeenCalled();
    expect(prisma.salesOrderLine.updateMany).not.toHaveBeenCalled();
    expect(upsertPrice).toHaveBeenCalled();
  });
});
