/**
 * Slice 5 — Operational IDOR / cross-tenant graph isolation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  canInStoreMock,
  customerFindUnique,
  customerUpdate,
  supplierFindUnique,
  supplierUpdate,
  warehouseFindUnique,
  warehouseUpdate,
  salesOrderFindUnique,
  salesOrderFindFirst,
  purchaseOrderFindUnique,
  purchaseOrderFindFirst,
  balanceFindUnique,
  storeFindUnique,
  skuFindFirst,
} = vi.hoisted(() => ({
  canInStoreMock: vi.fn(),
  customerFindUnique: vi.fn(),
  customerUpdate: vi.fn(),
  supplierFindUnique: vi.fn(),
  supplierUpdate: vi.fn(),
  warehouseFindUnique: vi.fn(),
  warehouseUpdate: vi.fn(),
  salesOrderFindUnique: vi.fn(),
  salesOrderFindFirst: vi.fn(),
  purchaseOrderFindUnique: vi.fn(),
  purchaseOrderFindFirst: vi.fn(),
  balanceFindUnique: vi.fn(),
  storeFindUnique: vi.fn(),
  skuFindFirst: vi.fn(),
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
  resolveStoreAccess: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    customer: {
      findUnique: customerFindUnique,
      update: customerUpdate,
      count: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    supplier: {
      findUnique: supplierFindUnique,
      update: supplierUpdate,
      count: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    warehouse: {
      findUnique: warehouseFindUnique,
      update: warehouseUpdate,
      count: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    salesOrder: {
      findUnique: salesOrderFindUnique,
      findFirst: salesOrderFindFirst,
      count: vi.fn(),
      findMany: vi.fn(),
    },
    purchaseOrder: {
      findUnique: purchaseOrderFindUnique,
      findFirst: purchaseOrderFindFirst,
    },
    inventoryBalance: { findUnique: balanceFindUnique },
    store: { findUnique: storeFindUnique },
    sku: { findFirst: skuFindFirst },
    productStoreConfiguration: { findUnique: vi.fn() },
    stockMovement: { findFirst: vi.fn(), count: vi.fn(), findMany: vi.fn() },
  },
}));

import { updateCustomer } from "@/server/customers/customer-service";
import { updateSupplier } from "@/server/suppliers/supplier-service";
import { updateWarehouse } from "@/server/inventory/warehouse-service";
import { getOrderDetail } from "@/server/orders/order-queries";
import { getPurchaseOrderDetail } from "@/server/purchasing/purchase-order-queries";
import { getInventoryBalanceById } from "@/server/inventory/inventory-balance-queries";
import {
  assertCustomerForStoreProbe,
  assertSameStoreResources,
  assertSkuOrganizationProbe,
  assertSupplierForStoreProbe,
  assertWarehouseForStoreProbe,
} from "@/server/tenancy/operational-graph";

const ownerA = { id: "owner_a", role: "admin" as const };
const STORE_A = "store_a";
const STORE_B = "store_b";
const ORG_A = "org_a";
const ORG_B = "org_b";

describe("operational isolation — customers/suppliers/warehouses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1–2. cross-org customer mutation returns 404 (no leak)", async () => {
    customerFindUnique.mockResolvedValue({
      id: "cust_b",
      storeId: STORE_B,
      name: "B Co",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    canInStoreMock.mockResolvedValue(false);
    const result = await updateCustomer(ownerA, "cust_b", { name: "Hijack" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.error).toMatch(/not found/i);
    }
    expect(customerUpdate).not.toHaveBeenCalled();
  });

  it("3–4. cross-org supplier mutation returns 404", async () => {
    supplierFindUnique.mockResolvedValue({
      id: "sup_b",
      storeId: STORE_B,
      name: "B Sup",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    canInStoreMock.mockResolvedValue(false);
    const result = await updateSupplier(ownerA, "sup_b", { name: "Hijack" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
    expect(supplierUpdate).not.toHaveBeenCalled();
  });

  it("5–6. cross-org warehouse mutation returns 404", async () => {
    warehouseFindUnique.mockResolvedValue({
      id: "wh_b",
      storeId: STORE_B,
      name: "B WH",
      code: null,
      type: "main",
      address: null,
      status: "active",
    });
    canInStoreMock.mockResolvedValue(false);
    const result = await updateWarehouse(ownerA, "wh_b", { name: "Hijack" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
    expect(warehouseUpdate).not.toHaveBeenCalled();
  });

  it("same-store customer update succeeds", async () => {
    customerFindUnique.mockResolvedValue({
      id: "cust_a",
      storeId: STORE_A,
      name: "A Co",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    canInStoreMock.mockResolvedValue(true);
    customerUpdate.mockResolvedValue({
      id: "cust_a",
      storeId: STORE_A,
      name: "A Co Renamed",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await updateCustomer(ownerA, "cust_a", {
      name: "A Co Renamed",
    });
    expect(result.ok).toBe(true);
  });
});

describe("operational isolation — orders / PO / inventory reads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("7–8. cross-org sales order read is 404", async () => {
    canInStoreMock.mockResolvedValue(true);
    salesOrderFindFirst.mockResolvedValue(null);
    const result = await getOrderDetail(ownerA, STORE_A, "order_b");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("9–10. cross-org purchase order read is 404 (auth before hydrate)", async () => {
    purchaseOrderFindUnique.mockResolvedValue({ storeId: STORE_B });
    canInStoreMock.mockResolvedValue(false);
    const result = await getPurchaseOrderDetail(ownerA, "po_b");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.error).toMatch(/not found/i);
    }
    expect(purchaseOrderFindFirst).not.toHaveBeenCalled();
  });

  it("13–15. cross-org inventory balance / movements deny as not found", async () => {
    balanceFindUnique.mockResolvedValue({
      id: "bal_b",
      warehouseId: "wh_b",
      skuId: "sku_b",
      quantityOnHand: 10,
      quantityReserved: 0,
      warehouse: {
        id: "wh_b",
        name: "B",
        storeId: STORE_B,
        status: "active",
      },
      sku: {
        id: "sku_b",
        code: "B-1",
        organizationId: ORG_B,
        product: {
          id: "p_b",
          name: "B Prod",
          status: "active",
          trackingPolicy: "none",
        },
      },
    });
    canInStoreMock.mockResolvedValue(false);
    const result = await getInventoryBalanceById(ownerA, "bal_b");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("BALANCE_NOT_FOUND");
    }
  });

  it("inventory balance rejects SKU org mismatch even with store access", async () => {
    balanceFindUnique.mockResolvedValue({
      id: "bal_x",
      warehouseId: "wh_a",
      skuId: "sku_b",
      quantityOnHand: 1,
      quantityReserved: 0,
      warehouse: {
        id: "wh_a",
        name: "A",
        storeId: STORE_A,
        status: "active",
      },
      sku: {
        id: "sku_b",
        code: "B-1",
        organizationId: ORG_B,
        product: {
          id: "p_b",
          name: "B",
          status: "active",
          trackingPolicy: "none",
        },
      },
    });
    canInStoreMock.mockResolvedValue(true);
    storeFindUnique.mockResolvedValue({ organizationId: ORG_A });
    const result = await getInventoryBalanceById(ownerA, "bal_x");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("BALANCE_NOT_FOUND");
  });
});

describe("graph edge invariants (pure)", () => {
  it("17–22. same-store / same-org resource pairs", () => {
    expect(assertSameStoreResources(STORE_A, STORE_A)).toBe(true);
    expect(assertSameStoreResources(STORE_A, STORE_B)).toBe(false);
    expect(assertWarehouseForStoreProbe({ id: "w", storeId: STORE_A }, STORE_A)).toBe(
      true,
    );
    expect(assertWarehouseForStoreProbe({ id: "w", storeId: STORE_B }, STORE_A)).toBe(
      false,
    );
    expect(assertSupplierForStoreProbe({ id: "s", storeId: STORE_B, status: "active" }, STORE_A)).toBe(
      false,
    );
    expect(assertSkuOrganizationProbe(ORG_A, ORG_A)).toBe(true);
    expect(assertSkuOrganizationProbe(ORG_B, ORG_A)).toBe(false);
  });

  it("A order + B customer rejected by store match helper", () => {
    expect(
      assertCustomerForStoreProbe(
        { id: "c", storeId: STORE_B, status: "active" },
        STORE_A,
      ),
    ).toBe(false);
    expect(
      assertCustomerForStoreProbe(
        { id: "c", storeId: STORE_A, status: "active" },
        STORE_A,
      ),
    ).toBe(true);
  });
});

describe("legacy admin cannot bypass store gate", () => {
  it("29. User.role admin still requires canInStore for customer update", async () => {
    const legacyAdmin = { id: "legacy", role: "admin" as const };
    customerFindUnique.mockResolvedValue({
      id: "cust_b",
      storeId: STORE_B,
      name: "B",
      email: null,
      phone: null,
      notes: null,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    canInStoreMock.mockResolvedValue(false);
    const result = await updateCustomer(legacyAdmin, "cust_b", {
      name: "Nope",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
    expect(canInStoreMock).toHaveBeenCalled();
  });
});
