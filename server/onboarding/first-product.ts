import type { PolicyUser } from "@/lib/rbac";
import { createProductBodySchema } from "@/lib/validations/catalogue";
import { prisma } from "@/server/db/client";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { applyProductLifecycle } from "@/server/catalogue/product-lifecycle-service";
import { createProduct, type ProductListRow } from "@/server/catalogue/product-service";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";

/**
 * First-product onboarding orchestration — composes existing domain commands:
 *   1. createProduct (draft, enabled for the store, generated SKU) — one txn
 *   2. applyProductLifecycle("activate")
 *   3. optional initializeOpeningStock on the store's main warehouse
 *
 * The product (active + enabled) is the onboarding milestone. Opening stock is
 * optional and reported separately, so a stock failure never invites the
 * caller to create the product again. Each step keeps its own authorization
 * and derives the organization from the same store; the pre-flight below only
 * guarantees no write happens for a store the actor cannot write to.
 */

export const OPENING_STOCK_QUANTITY_MESSAGE =
  "Enter a whole number greater than 0, or leave blank.";

export type FirstProductInput = {
  name: string;
  /** null / undefined → no opening stock. Otherwise a positive whole number. */
  openingStockQuantity?: number | null | undefined;
  /** Client-asserted organization; must equal the store's organization. */
  organizationId?: string | undefined;
};

export type FirstProductOpeningStock =
  | { status: "skipped" }
  | {
      status: "initialized";
      warehouseId: string;
      movementId: string;
      quantity: number;
    }
  | {
      status: "failed";
      error: string;
      /** Present when a warehouse was resolved — retry via the inventory API. */
      warehouseId: string | null;
    };

export type FirstProductResult =
  | {
      ok: true;
      product: ProductListRow;
      openingStock: FirstProductOpeningStock;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code?: string;
      /** Set only when a draft was created but could not be activated. */
      productId?: string;
    };

function isPositiveWholeNumber(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

async function findMainWarehouseId(storeId: string): Promise<string | null> {
  const warehouse = await prisma.warehouse.findFirst({
    where: { storeId, type: "main", status: "active" },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  return warehouse?.id ?? null;
}

export async function createFirstProductForOnboarding(
  actor: PolicyUser,
  storeId: string,
  input: FirstProductInput,
): Promise<FirstProductResult> {
  const quantity = input.openingStockQuantity ?? null;
  if (quantity !== null && !isPositiveWholeNumber(quantity)) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_FAILED",
      error: OPENING_STOCK_QUANTITY_MESSAGE,
    };
  }

  const productBody = createProductBodySchema.safeParse({
    name: input.name,
    storeId,
    enableForStore: true,
  });
  if (!productBody.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_FAILED",
      error: "Product name is required.",
    };
  }

  const ctx = await resolveCatalogueContext(actor, {
    storeId,
    explicitOrganizationId: input.organizationId ?? null,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const warehouseId =
    quantity === null ? null : await findMainWarehouseId(storeId);

  const created = await createProduct(actor, productBody.data);
  if (!created.ok) {
    return {
      ok: false,
      status: created.status,
      code: created.code,
      error: created.error,
    };
  }

  const activated = await applyProductLifecycle(actor, created.product.id, {
    storeId,
    action: "activate",
  });
  if (!activated.ok) {
    return {
      ok: false,
      status: activated.status,
      code: activated.code,
      error: activated.error,
      productId: created.product.id,
    };
  }

  const product: ProductListRow = { ...created.product, status: activated.status };

  if (quantity === null) {
    return { ok: true, product, openingStock: { status: "skipped" } };
  }

  if (!warehouseId) {
    return {
      ok: true,
      product,
      openingStock: {
        status: "failed",
        error: "This location has no active main stock area.",
        warehouseId: null,
      },
    };
  }

  const stock = await initializeOpeningStock(actor, {
    warehouseId,
    skuId: created.product.skuId,
    quantity,
  });

  return {
    ok: true,
    product,
    openingStock: stock.ok
      ? {
          status: "initialized",
          warehouseId,
          movementId: stock.movementId,
          quantity,
        }
      : { status: "failed", error: stock.error, warehouseId },
  };
}
