import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findUniqueStore,
  findUniqueBarcode,
  findFirstProduct,
  findManyBarcode,
  createBarcode,
  deleteManyBarcode,
  canInStoreMock,
  resolveCatalogueContextMock,
} = vi.hoisted(() => ({
  findUniqueStore: vi.fn(),
  findUniqueBarcode: vi.fn(),
  findFirstProduct: vi.fn(),
  findManyBarcode: vi.fn(),
  createBarcode: vi.fn(),
  deleteManyBarcode: vi.fn(),
  canInStoreMock: vi.fn(),
  resolveCatalogueContextMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    store: { findUnique: findUniqueStore },
    productBarcode: {
      findUnique: findUniqueBarcode,
      findMany: findManyBarcode,
      create: createBarcode,
      deleteMany: deleteManyBarcode,
    },
    product: { findFirst: findFirstProduct },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/catalogue/catalogue-context", () => ({
  resolveCatalogueContext: resolveCatalogueContextMock,
}));

import {
  listProductBarcodes,
  registerProductBarcode,
  removeProductBarcode,
  resolveBarcode,
} from "@/server/catalogue/barcode-service";

const actor = { id: "u1", role: "admin" as const };
const okCtx = {
  ok: true as const,
  organizationId: "org1",
  storeId: "st1",
  canWrite: true,
  context: {} as never,
};

describe("barcode-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue({ organizationId: "org1" });
    resolveCatalogueContextMock.mockResolvedValue(okCtx);
  });

  it("resolveBarcode returns the catalogue item for an org barcode", async () => {
    findUniqueBarcode.mockResolvedValue({
      id: "b1",
      value: "5901234123457",
      symbology: "EAN_13",
      sku: {
        id: "s1",
        code: "EL-1",
        product: {
          id: "p1",
          name: "Switch",
          status: "active",
          type: "stocked",
          quantityMode: "discrete",
          unitLabel: "pcs",
        },
      },
    });

    const result = await resolveBarcode(actor, {
      storeId: "st1",
      value: " 5901234123457 ",
      purpose: "catalogue",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.item).toMatchObject({
      skuId: "s1",
      productId: "p1",
      value: "5901234123457",
    });
    expect(findUniqueBarcode).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_value: {
            organizationId: "org1",
            value: "5901234123457",
          },
        },
      }),
    );
  });

  it("resolveBarcode unknown barcode → BARCODE_NOT_FOUND without leaking other orgs", async () => {
    findUniqueBarcode.mockResolvedValue(null);
    const result = await resolveBarcode(actor, {
      storeId: "st1",
      value: "0000000000000",
      purpose: "pos",
    });
    expect(result).toMatchObject({
      ok: false,
      status: 404,
      code: "BARCODE_NOT_FOUND",
    });
  });

  it("resolveBarcode enforces purpose permission", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await resolveBarcode(actor, {
      storeId: "st1",
      value: "5901234123457",
      purpose: "pos",
    });
    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(canInStoreMock).toHaveBeenCalledWith(actor, "pos.checkout", "st1");
  });

  it("registerProductBarcode creates a row and rejects org conflicts", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      status: "active",
      sku: { id: "s1" },
    });
    findUniqueBarcode.mockResolvedValue(null);
    createBarcode.mockResolvedValue({
      id: "b1",
      value: "5901234123457",
      symbology: "EAN_13",
      source: "MANUAL",
      skuId: "s1",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    });

    const created = await registerProductBarcode(actor, "p1", {
      storeId: "st1",
      value: "5901234123457",
      source: "MANUAL",
    });
    expect(created.ok).toBe(true);

    findUniqueBarcode.mockResolvedValue({
      id: "b-other",
      skuId: "s2",
      sku: { code: "OTHER", product: { name: "Other" } },
    });
    const conflict = await registerProductBarcode(actor, "p1", {
      storeId: "st1",
      value: "5901234123457",
      source: "MANUAL",
    });
    expect(conflict).toMatchObject({
      ok: false,
      code: "BARCODE_CONFLICT",
      status: 409,
    });
  });

  it("registerProductBarcode allows multiple barcodes on one SKU", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      status: "active",
      sku: { id: "s1" },
    });
    findUniqueBarcode.mockResolvedValue(null);
    createBarcode
      .mockResolvedValueOnce({
        id: "b1",
        value: "5901234123457",
        symbology: "EAN_13",
        source: "MANUAL",
        skuId: "s1",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .mockResolvedValueOnce({
        id: "b2",
        value: "SUP-ALT-01",
        symbology: "CODE_128",
        source: "SCANNER",
        skuId: "s1",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

    const a = await registerProductBarcode(actor, "p1", {
      storeId: "st1",
      value: "5901234123457",
      source: "MANUAL",
    });
    const b = await registerProductBarcode(actor, "p1", {
      storeId: "st1",
      value: "SUP-ALT-01",
      source: "SCANNER",
    });
    expect(a.ok && b.ok).toBe(true);
    expect(createBarcode).toHaveBeenCalledTimes(2);
  });

  it("list and remove are scoped to the product SKU", async () => {
    findFirstProduct.mockResolvedValue({ sku: { id: "s1" } });
    findManyBarcode.mockResolvedValue([
      {
        id: "b1",
        value: "AAA1",
        symbology: "OTHER",
        source: "MANUAL",
        skuId: "s1",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    const listed = await listProductBarcodes(actor, "p1", "st1");
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.barcodes).toHaveLength(1);

    deleteManyBarcode.mockResolvedValue({ count: 1 });
    const removed = await removeProductBarcode(actor, "p1", "b1", "st1");
    expect(removed).toEqual({ ok: true });
    expect(deleteManyBarcode).toHaveBeenCalledWith({
      where: { id: "b1", organizationId: "org1", skuId: "s1" },
    });
  });

  it("rejects invalid barcode input at the service boundary via empty product", async () => {
    findFirstProduct.mockResolvedValue(null);
    const result = await registerProductBarcode(actor, "missing", {
      storeId: "st1",
      value: "5901234123457",
      source: "MANUAL",
    });
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_NOT_FOUND" });
  });
});
