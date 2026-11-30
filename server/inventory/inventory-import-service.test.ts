import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  canInStoreMock,
  findUniqueStore,
  findManyWarehouse,
  findFirstSku,
  findUniqueConfig,
  findUniqueBatch,
  createBatch,
  findFirstDupBatch,
  updateBatch,
  findManyRows,
  updateRow,
  updateManyRows,
  transactionMock,
  queryRawMock,
  openingInTxMock,
  receiveInTxMock,
  assertStockInAllowedMock,
} = vi.hoisted(() => ({
  canInStoreMock: vi.fn(),
  findUniqueStore: vi.fn(),
  findManyWarehouse: vi.fn(),
  findFirstSku: vi.fn(),
  findUniqueConfig: vi.fn(),
  findUniqueBatch: vi.fn(),
  createBatch: vi.fn(),
  findFirstDupBatch: vi.fn(),
  updateBatch: vi.fn(),
  findManyRows: vi.fn(),
  updateRow: vi.fn(),
  updateManyRows: vi.fn(),
  transactionMock: vi.fn(),
  queryRawMock: vi.fn(),
  openingInTxMock: vi.fn(),
  receiveInTxMock: vi.fn(),
  assertStockInAllowedMock: vi.fn(),
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    store: { findUnique: findUniqueStore },
    warehouse: { findMany: findManyWarehouse },
    sku: { findFirst: findFirstSku },
    productStoreConfiguration: { findUnique: findUniqueConfig },
    inventoryImportBatch: {
      findUnique: findUniqueBatch,
      findFirst: findFirstDupBatch,
      create: createBatch,
      update: updateBatch,
    },
    inventoryImportRow: {
      findMany: findManyRows,
      update: updateRow,
      updateMany: updateManyRows,
    },
    $transaction: transactionMock,
    $queryRaw: queryRawMock,
  },
}));

vi.mock("@/server/inventory/inventory-commands", () => ({
  initializeOpeningStockInTx: openingInTxMock,
  receiveStockInTx: receiveInTxMock,
  assertStockInAllowed: assertStockInAllowedMock,
}));

import {
  commitInventoryImport,
  previewInventoryImport,
  resolveImportWarehouseContext,
} from "@/server/inventory/inventory-import-service";
import { computeImportFingerprint } from "@/lib/inventory/import-fingerprint";

const actor = { id: "u1", role: "admin" as const };
const submissionKey = "invsub_test_key_abc123";

function csvOpening() {
  return "warehouse,sku,quantity,mode\nMain warehouse,SKU-1,10,opening\n";
}

describe("commitInventoryImport (G23)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: "MAIN", status: "active" },
    ]);
    findFirstSku.mockResolvedValue({
      id: "s1",
      productId: "p1",
      product: { type: "stocked", status: "active" },
    });
    findUniqueConfig.mockResolvedValue({ enabled: true });
    findUniqueBatch.mockResolvedValue(null);
    findFirstDupBatch.mockResolvedValue(null);
    findManyRows.mockResolvedValue([]);
    updateBatch.mockImplementation(async ({ data, include }: { data: unknown; include?: unknown }) => ({
      id: "batch1",
      submissionKey,
      fingerprint: "fp",
      status: data && typeof data === "object" && "status" in data
        ? (data as { status: string }).status
        : "COMPLETED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      completedAt: null,
      rows: include
        ? [
            {
              sourceRowNumber: 2,
              rowKey: "main warehouse::sku-1",
              status: "POSTED",
              warehouseId: "w1",
              skuId: "s1",
              quantityAfter: 10,
              movementId: "m1",
              mode: "opening",
              errorCode: null,
              errorMessage: null,
            },
          ]
        : undefined,
    }));
    createBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint: "will-be-replaced",
      status: "STAGED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      completedAt: null,
      rows: [
        {
          id: "row1",
          sourceRowNumber: 2,
          rowKey: "main warehouse::sku-1",
          status: "PENDING",
          warehouseId: "w1",
          skuId: "s1",
          quantityAfter: null,
          movementId: null,
          mode: "opening",
          errorCode: null,
          errorMessage: null,
        },
      ],
    });
    findManyRows.mockResolvedValue([{ id: "row1" }]);
    openingInTxMock.mockResolvedValue({
      movementId: "m1",
      quantityAfter: 10,
      quantityBefore: 0,
      quantityDelta: 10,
      balanceId: "b1",
    });
    receiveInTxMock.mockResolvedValue({
      movementId: "m2",
      quantityAfter: 15,
      quantityBefore: 10,
      quantityDelta: 5,
      balanceId: "b1",
    });
    assertStockInAllowedMock.mockResolvedValue(undefined);

    transactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        inventoryImportBatch: {
          findFirst: vi.fn().mockResolvedValue({
            id: "batch1",
            storeId: "st1",
            fingerprint: createBatch.mock.results[0]?.value?.fingerprint ?? "fp",
            status: "PROCESSING",
            payloadPurgedAt: null,
          }),
        },
        inventoryImportRow: {
          update: updateRow,
        },
        $queryRaw: queryRawMock,
        sku: { findFirst: findFirstSku },
      };
      // Align fingerprint with created batch after create resolves
      return fn(tx);
    });

    queryRawMock.mockResolvedValue([
      {
        id: "row1",
        status: "PENDING",
        warehouseId: "w1",
        skuId: "s1",
        quantity: 10,
        mode: "opening",
        notes: null,
        rowKey: "main warehouse::sku-1",
        movementId: null,
      },
    ]);
  });

  it("rejects duplicate warehouse+sku in file before creating a batch", async () => {
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText:
        "warehouse,sku,quantity\nMain warehouse,SKU-1,10\nMain warehouse,SKU-1,5\n",
      defaultMode: "opening",
      submissionKey,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(422);
    expect(createBatch).not.toHaveBeenCalled();
  });

  it("requires submissionKey (schema enforced by callers; service assumes present)", async () => {
    const { fingerprint } = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { warehouse: "warehouse", sku: "sku", quantity: "quantity", mode: "mode" },
      rows: [
        {
          row: 2,
          warehouse: "Main warehouse",
          sku: "SKU-1",
          quantity: 10,
          mode: "opening",
        },
      ],
    });
    createBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint,
      status: "STAGED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [
        {
          id: "row1",
          sourceRowNumber: 2,
          rowKey: "main warehouse::sku-1",
          status: "PENDING",
          warehouseId: "w1",
          skuId: "s1",
          quantityAfter: null,
          movementId: null,
          mode: "opening",
          errorCode: null,
          errorMessage: null,
        },
      ],
    });
    transactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        inventoryImportBatch: {
          findFirst: vi.fn().mockResolvedValue({
            id: "batch1",
            storeId: "st1",
            fingerprint,
            status: "PROCESSING",
            payloadPurgedAt: null,
          }),
        },
        inventoryImportRow: { update: updateRow },
        $queryRaw: queryRawMock,
      };
      return fn(tx);
    });
    updateBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint,
      status: "COMPLETED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [
        {
          sourceRowNumber: 2,
          rowKey: "main warehouse::sku-1",
          status: "POSTED",
          warehouseId: "w1",
          skuId: "s1",
          quantityAfter: 10,
          movementId: "m1",
          mode: "opening",
          errorCode: null,
          errorMessage: null,
        },
      ],
    });

    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: csvOpening(),
      defaultMode: "opening",
      submissionKey,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(createBatch).toHaveBeenCalled();
    expect(openingInTxMock).toHaveBeenCalled();
    expect(result.report.batchId).toBe("batch1");
    expect(result.report.submissionKey).toBe(submissionKey);
  });

  it("rejects same submissionKey with a different fingerprint", async () => {
    findUniqueBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint: "other-fingerprint",
      status: "STAGED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [],
    });
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: csvOpening(),
      defaultMode: "opening",
      submissionKey,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(409);
    expect(result.code).toBe("IMPORT_FINGERPRINT_CONFLICT");
    expect(createBatch).not.toHaveBeenCalled();
  });

  it("marks unresolved SKU as INVALID without calling stock commands", async () => {
    findFirstSku.mockResolvedValue(null);
    const { fingerprint } = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { warehouse: "warehouse", sku: "sku", quantity: "quantity", mode: "mode" },
      rows: [
        {
          row: 2,
          warehouse: "Main warehouse",
          sku: "OTHER-ORG-SKU",
          quantity: 5,
          mode: "opening",
        },
      ],
    });
    createBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint,
      status: "STAGED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [
        {
          id: "row1",
          sourceRowNumber: 2,
          rowKey: "main warehouse::other-org-sku",
          status: "INVALID",
          warehouseId: null,
          skuId: null,
          quantityAfter: null,
          movementId: null,
          mode: "opening",
          errorCode: "SKU_NOT_FOUND",
          errorMessage: 'SKU "OTHER-ORG-SKU" not found.',
        },
      ],
    });
    findManyRows.mockResolvedValue([]); // no eligible rows
    updateBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint,
      status: "COMPLETED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [
        {
          sourceRowNumber: 2,
          rowKey: "main warehouse::other-org-sku",
          status: "INVALID",
          warehouseId: null,
          skuId: null,
          quantityAfter: null,
          movementId: null,
          mode: "opening",
          errorCode: "SKU_NOT_FOUND",
          errorMessage: 'SKU "OTHER-ORG-SKU" not found.',
        },
      ],
    });

    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText:
        "warehouse,sku,quantity,mode\nMain warehouse,OTHER-ORG-SKU,5,opening\n",
      defaultMode: "opening",
      submissionKey,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(openingInTxMock).not.toHaveBeenCalled();
    expect(result.report.results[0]?.ok).toBe(false);
    if (result.report.results[0]?.ok === false) {
      expect(result.report.results[0].code).toBe("SKU_NOT_FOUND");
      expect(result.report.results[0].status).toBe("INVALID");
    }
  });

  it("commits without a warehouse column when the store has one active warehouse", async () => {
    const { fingerprint } = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { sku: "sku", quantity: "quantity" },
      rows: [
        {
          row: 2,
          warehouse: "Main warehouse",
          sku: "SKU-1",
          quantity: 10,
          mode: "opening",
        },
      ],
    });
    createBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint,
      status: "STAGED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [
        {
          id: "row1",
          sourceRowNumber: 2,
          rowKey: "main warehouse::sku-1",
          status: "PENDING",
          warehouseId: "w1",
          skuId: "s1",
          quantityAfter: null,
          movementId: null,
          mode: "opening",
          errorCode: null,
          errorMessage: null,
        },
      ],
    });
    transactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        inventoryImportBatch: {
          findFirst: vi.fn().mockResolvedValue({
            id: "batch1",
            storeId: "st1",
            fingerprint,
            status: "PROCESSING",
            payloadPurgedAt: null,
          }),
        },
        inventoryImportRow: { update: updateRow },
        $queryRaw: queryRawMock,
      };
      return fn(tx);
    });
    updateBatch.mockResolvedValue({
      id: "batch1",
      submissionKey,
      fingerprint,
      status: "COMPLETED",
      storeId: "st1",
      organizationId: "org1",
      payloadExpiresAt: new Date(Date.now() + 86400000),
      payloadPurgedAt: null,
      rows: [
        {
          sourceRowNumber: 2,
          rowKey: "main warehouse::sku-1",
          status: "POSTED",
          warehouseId: "w1",
          skuId: "s1",
          quantityAfter: 10,
          movementId: "m1",
          mode: "opening",
          errorCode: null,
          errorMessage: null,
        },
      ],
    });

    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: "sku,quantity\nSKU-1,10\n",
      defaultMode: "opening",
      submissionKey,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(createBatch).toHaveBeenCalled();
    expect(openingInTxMock).toHaveBeenCalled();
  });

  it("rejects an inaccessible defaultWarehouseId", async () => {
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: "sku,quantity\nSKU-1,10\n",
      defaultMode: "opening",
      defaultWarehouseId: "wh-foreign",
      submissionKey,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/not available/i);
    expect(createBatch).not.toHaveBeenCalled();
  });

  it("requires warehouse mapping when multiple warehouses and no destination", async () => {
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: "MAIN", status: "active" },
      { id: "w2", name: "East Depot", code: "EAST", status: "active" },
    ]);
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: "sku,quantity\nSKU-1,10\n",
      defaultMode: "opening",
      submissionKey,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/warehouse/i);
    expect(createBatch).not.toHaveBeenCalled();
  });
});

describe("resolveImportWarehouseContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("auto-selects the only active warehouse", async () => {
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: "MAIN" },
    ]);
    const result = await resolveImportWarehouseContext("st1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.context.singleEligible).toBe(true);
    expect(result.context.defaultWarehouseId).toBe("w1");
    expect(result.context.defaultWarehouseText).toBe("Main warehouse");
  });

  it("does not invent a default when multiple warehouses exist", async () => {
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: null },
      { id: "w2", name: "East Depot", code: null },
    ]);
    const result = await resolveImportWarehouseContext("st1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.context.defaultWarehouseId).toBeNull();
    expect(result.context.singleEligible).toBe(false);
  });

  it("accepts a verified preferred warehouse among many", async () => {
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: null },
      { id: "w2", name: "East Depot", code: null },
    ]);
    const result = await resolveImportWarehouseContext("st1", "w2");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.context.defaultWarehouseId).toBe("w2");
    expect(result.context.defaultWarehouseText).toBe("East Depot");
  });
});

describe("previewInventoryImport mode + warehouse defaults", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: "MAIN", status: "active" },
    ]);
  });

  it("preview applies selected defaultMode when Mode column is absent", async () => {
    const result = await previewInventoryImport(actor, {
      storeId: "st1",
      csvText: "warehouse,sku,quantity\nMain warehouse,SKU-1,7\n",
      defaultMode: "receipt",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sampleRows[0]?.mode).toBe("receipt");
    expect(result.warehouseContext.defaultWarehouseId).toBe("w1");
  });

  it("preview fills warehouse from the single active stock area", async () => {
    const result = await previewInventoryImport(actor, {
      storeId: "st1",
      csvText: "sku,quantity\nSKU-1,7\n",
      defaultMode: "opening",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.requiredMissing).toEqual([]);
    expect(result.sampleRows[0]?.warehouse).toBe("Main warehouse");
    expect(result.sampleRows[0]?.mode).toBe("opening");
  });
});

