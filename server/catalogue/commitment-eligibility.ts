import type {
  Prisma,
  ProductStatus,
  ProductType,
  QuantityMode,
} from "@prisma/client";
import { lockSkusForShare } from "@/server/catalogue/sku-lock";
import { fail, type InventoryErrorCode } from "@/server/inventory/inventory-errors";

/**
 * Commitment gate (catalogue-owned). Decides whether a product may enter NEW
 * work in a store. Execution of already-committed work (fulfil, receive,
 * cancel) must NOT call this — it only passes the physical gate (D-1).
 */
export type CommitmentOperation = "sale" | "purchase" | "transfer" | "stock_in";

export type CommitmentInput = {
  organizationId: string;
  storeId: string;
  skuIds: string[];
  operation: CommitmentOperation;
  /**
   * "share" takes lockSkusForShare before reading (authoritative paths:
   * confirm, order, ship, stock in). "none" for draft create/update feedback.
   */
  lock?: "share" | "none";
};

export type CommitmentFailure = {
  ok: false;
  code: InventoryErrorCode;
  message: string;
};

export type CommitmentResult =
  | { ok: true; productTypes: Map<string, ProductType> }
  | CommitmentFailure;

function failure(code: InventoryErrorCode, message: string): CommitmentFailure {
  return { ok: false, code, message };
}

export async function evaluateCommitment(
  db: Prisma.TransactionClient,
  input: CommitmentInput,
): Promise<CommitmentResult> {
  const ids = [...new Set(input.skuIds)];
  if (ids.length === 0) return { ok: true, productTypes: new Map() };

  if (input.lock === "share") {
    await lockSkusForShare(db, ids);
  }

  const skus = await db.sku.findMany({
    where: { id: { in: ids }, organizationId: input.organizationId },
    select: {
      id: true,
      code: true,
      product: {
        select: {
          status: true,
          type: true,
          isSellable: true,
          isPurchasable: true,
          storeConfigs: {
            where: { storeId: input.storeId },
            select: {
              enabled: true,
              salesEnabled: true,
              purchasingEnabled: true,
            },
          },
        },
      },
    },
  });

  const byId = new Map(skus.map((s) => [s.id, s]));
  const productTypes = new Map<string, ProductType>();

  for (const id of ids.sort()) {
    const sku = byId.get(id);
    if (!sku) return failure("SKU_NOT_FOUND", "SKU not found.");

    const p = sku.product;
    const label = `SKU ${sku.code}`;
    const config = p.storeConfigs[0] ?? null;

    if (p.status !== "active") {
      return failure(
        "PRODUCT_STATUS_BLOCKED",
        `${label}: product status "${p.status}" does not allow new ${describe(input.operation)}.`,
      );
    }

    if (input.operation === "sale" && !p.isSellable) {
      return failure("NOT_SELLABLE", `${label}: product is not sellable.`);
    }
    if (input.operation === "purchase" && !p.isPurchasable) {
      return failure("NOT_PURCHASABLE", `${label}: product is not purchasable.`);
    }
    if (
      (input.operation === "transfer" || input.operation === "stock_in") &&
      p.type !== "stocked"
    ) {
      return failure(
        "NOT_STOCKED",
        `${label}: product is not stocked; it has no inventory quantities.`,
      );
    }

    if (!config || !config.enabled) {
      return failure(
        "STORE_NOT_ENABLED",
        `${label}: product is not enabled for this store.`,
      );
    }
    if (input.operation === "sale" && !config.salesEnabled) {
      return failure(
        "STORE_SALES_DISABLED",
        `${label}: sales are disabled for this product in this store.`,
      );
    }
    if (input.operation === "purchase" && !config.purchasingEnabled) {
      return failure(
        "STORE_PURCHASING_DISABLED",
        `${label}: purchasing is disabled for this product in this store.`,
      );
    }

    productTypes.set(id, p.type);
  }

  return { ok: true, productTypes };
}

/** Throws InventoryError on the first failing SKU; returns each SKU's product type. */
export async function assertCommitmentAllowed(
  db: Prisma.TransactionClient,
  input: CommitmentInput,
): Promise<Map<string, ProductType>> {
  const result = await evaluateCommitment(db, input);
  if (!result.ok) fail(result.code, result.message);
  return result.productTypes;
}

export type SkuProductState = {
  type: ProductType;
  status: ProductStatus;
  quantityMode: QuantityMode;
  unitLabel: string | null;
  /** Product display name — used for SalesOrderLine.nameSnapshot (D-SNAP). */
  name: string;
  /** SKU code — used for SalesOrderLine.codeSnapshot (D-SNAP). */
  code: string;
};

/**
 * Product type/status for SKUs in an organization, for execution paths
 * (fulfil, receive, cancel) that branch stocked vs non-stocked and apply only
 * the physical gate. Takes lockSkusForShare first, so execution serializes
 * with lifecycle and type changes (which hold FOR UPDATE and read stock and
 * open documents). Call after the document lock and before any balance lock.
 */
export async function loadSkuProductState(
  db: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<Map<string, SkuProductState>> {
  const ids = [...new Set(skuIds)];
  if (ids.length === 0) return new Map();
  await lockSkusForShare(db, ids);
  const skus = await db.sku.findMany({
    where: { id: { in: ids }, organizationId },
    select: {
      id: true,
      code: true,
      product: {
        select: {
          type: true,
          status: true,
          quantityMode: true,
          unitLabel: true,
          name: true,
        },
      },
    },
  });
  const state = new Map(
    skus.map((s) => [
      s.id,
      {
        type: s.product.type,
        status: s.product.status,
        quantityMode: s.product.quantityMode,
        unitLabel: s.product.unitLabel,
        name: s.product.name,
        code: s.code,
      } satisfies SkuProductState,
    ]),
  );
  for (const id of ids) {
    if (!state.has(id)) fail("SKU_NOT_FOUND", "SKU not found.");
  }
  return state;
}

/** Snapshot fields for a PRODUCT sales line (Phase 1 — SERVICE writes not enabled). */
export function productLineSnapshotFields(product: SkuProductState) {
  return {
    lineKind: "PRODUCT" as const,
    nameSnapshot: product.name,
    codeSnapshot: product.code,
    unitLabelSnapshot: product.unitLabel,
  };
}

function describe(op: CommitmentOperation): string {
  switch (op) {
    case "sale":
      return "sales";
    case "purchase":
      return "purchases";
    case "transfer":
      return "transfers";
    case "stock_in":
      return "stock in";
  }
}
