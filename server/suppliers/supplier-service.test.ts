import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findUniqueSupplier,
  updateSupplier,
  createSupplier,
  countSupplier,
  findManySupplier,
  findUniqueStore,
  canInStoreMock,
} = vi.hoisted(() => ({
  findUniqueSupplier: vi.fn(),
  updateSupplier: vi.fn(),
  createSupplier: vi.fn(),
  countSupplier: vi.fn(),
  findManySupplier: vi.fn(),
  findUniqueStore: vi.fn(),
  canInStoreMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    supplier: {
      findUnique: findUniqueSupplier,
      update: updateSupplier,
      create: createSupplier,
      count: countSupplier,
      findMany: findManySupplier,
    },
    store: { findUnique: findUniqueStore },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

import {
  archiveSupplier,
  createSupplier as createSupplierSvc,
  listSuppliers,
  updateSupplier as updateSupplierSvc,
} from "@/server/suppliers/supplier-service";

const operator = { id: "op1", role: "user" };

describe("supplier-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue({ id: "st1" });
  });

  it("lists with purchasing.read", async () => {
    countSupplier.mockResolvedValue(1);
    findManySupplier.mockResolvedValue([
      {
        id: "sup1",
        storeId: "st1",
        name: "Acme",
        email: null,
        phone: null,
        notes: null,
        status: "active",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]);
    const result = await listSuppliers(operator, "st1", {
      page: 1,
      pageSize: 25,
    });
    expect(result.ok).toBe(true);
    expect(canInStoreMock).toHaveBeenCalledWith(
      operator,
      "purchasing.read",
      "st1",
    );
  });

  it("denies create without purchasing.write", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await createSupplierSvc(operator, "st1", { name: "X" });
    expect(result.ok).toBe(false);
    expect(createSupplier).not.toHaveBeenCalled();
  });

  it("archives via status", async () => {
    findUniqueSupplier.mockResolvedValue({
      id: "sup1",
      storeId: "st1",
      name: "Acme",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    updateSupplier.mockResolvedValue({
      id: "sup1",
      storeId: "st1",
      name: "Acme",
      email: null,
      phone: null,
      notes: null,
      status: "archived",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await archiveSupplier(operator, "sup1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.supplier.status).toBe("archived");
  });

  it("enforces store isolation on update", async () => {
    canInStoreMock.mockResolvedValue(false);
    findUniqueSupplier.mockResolvedValue({
      id: "sup1",
      storeId: "stOther",
      name: "Acme",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await updateSupplierSvc(operator, "sup1", { name: "Nope" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });
});
