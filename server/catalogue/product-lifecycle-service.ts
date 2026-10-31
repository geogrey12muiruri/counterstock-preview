import type { Prisma, ProductStatus } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import { prisma } from "@/server/db/client";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { catalogueFail, type CatalogueFailure } from "@/server/catalogue/catalogue-errors";
import {
  resolveLifecycleAction,
  type ProductLifecycleAction,
} from "@/server/catalogue/lifecycle";
import {
  archiveBlockers,
  describeBlockers,
  loadSkuOpenWork,
} from "@/server/catalogue/product-open-work";
import { lockSkusForUpdate } from "@/server/catalogue/sku-lock";
import { isValidSkuCode } from "@/server/catalogue/sku-normalize";

export type ProductLifecycleInput = {
  storeId: string;
  action: ProductLifecycleAction;
  /** Restore only: replacement category (string) or explicit removal (null). */
  categoryId?: string | null;
};

export type ProductLifecycleResult = { ok: true; status: ProductStatus } | CatalogueFailure;

/**
 * Change Product.status (spec §7). Runs in one transaction:
 *
 *   Sku rows FOR UPDATE (sorted) → Product row FOR UPDATE → [Category FOR SHARE on restore]
 *
 * Every commitment, stock write and document line insert for the SKU takes at
 * least FOR KEY SHARE / FOR SHARE on the same Sku rows, so the status read,
 * the preconditions and the write below cannot interleave with them.
 */
export async function applyProductLifecycle(
  actor: PolicyUser,
  productId: string,
  input: ProductLifecycleInput,
): Promise<ProductLifecycleResult> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  if (input.categoryId !== undefined && input.action !== "restore") {
    return catalogueFail(400, "VALIDATION_FAILED", "categoryId is only accepted for restore.");
  }

  try {
    return await prisma.$transaction(
      (tx) => transitionProductInTx(tx, ctx.organizationId, productId, input),
      { timeout: 10_000 },
    );
  } catch {
    return catalogueFail(500, "INTERNAL_ERROR", "Could not change product status.");
  }
}

export async function transitionProductInTx(
  tx: Prisma.TransactionClient,
  organizationId: string,
  productId: string,
  input: Pick<ProductLifecycleInput, "action" | "categoryId">,
): Promise<ProductLifecycleResult> {
  const skuRefs = await tx.sku.findMany({
    where: { productId, organizationId },
    select: { id: true },
  });
  const skuIds = skuRefs.map((s) => s.id).sort();
  await lockSkusForUpdate(tx, skuIds);

  const rows = await tx.$queryRaw<
    Array<{ id: string; status: ProductStatus; categoryId: string | null }>
  >`
    SELECT id, status, "categoryId" FROM "Product"
    WHERE id = ${productId} AND "organizationId" = ${organizationId}
    FOR UPDATE
  `;
  const product = rows[0];
  if (!product) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const from = product.status;
  const to = resolveLifecycleAction(from, input.action);
  if (!to) {
    return catalogueFail(
      400,
      "INVALID_TRANSITION",
      `Cannot ${input.action} a product that is ${from}.`,
    );
  }

  let categoryUpdate: { categoryId: string | null } | undefined;

  if (to === "active" || input.action === "restore") {
    const skus = await tx.sku.findMany({
      where: { id: { in: skuIds } },
      select: { code: true },
    });
    if (skus.length === 0) {
      return catalogueFail(400, "SKU_REQUIRED", "Product has no SKU.");
    }
    if (skus.some((s) => !isValidSkuCode(s.code))) {
      return catalogueFail(400, "SKU_CODE_INVALID", "Product SKU code is invalid.");
    }
  }

  if (to === "archived") {
    const work = await loadSkuOpenWork(tx, organizationId, skuIds);
    const blockers = archiveBlockers(work);
    if (blockers.length > 0) {
      return catalogueFail(
        409,
        "ARCHIVE_BLOCKED",
        `Cannot archive: ${describeBlockers(work, blockers)}.`,
        { blockers, ...work },
      );
    }
  }

  if (input.action === "restore") {
    const restore = await restoreCategory(tx, organizationId, product.categoryId, input.categoryId);
    if (!restore.ok) return restore;
    categoryUpdate = restore.update;
  }

  const updated = await tx.product.update({
    where: { id: productId },
    data: { status: to, ...(categoryUpdate ?? {}) },
    select: { status: true },
  });
  return { ok: true, status: updated.status };
}

/**
 * Spec §7.3 restore: the category must be active. An archived category is
 * never reactivated or silently cleared; the operator supplies a new one or
 * explicitly removes it (null).
 */
async function restoreCategory(
  tx: Prisma.TransactionClient,
  organizationId: string,
  currentCategoryId: string | null,
  requested: string | null | undefined,
): Promise<{ ok: true; update?: { categoryId: string | null } } | CatalogueFailure> {
  if (requested === null) return { ok: true, update: { categoryId: null } };

  const categoryId = requested ?? currentCategoryId;
  if (!categoryId) return { ok: true };

  const rows = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status FROM "Category"
    WHERE id = ${categoryId} AND "organizationId" = ${organizationId}
    FOR SHARE
  `;
  const category = rows[0];

  if (requested === undefined) {
    if (!category || category.status !== "active") {
      return catalogueFail(
        409,
        "RESTORE_CATEGORY_REQUIRED",
        "The product's category is archived. Choose an active category or remove the category to restore.",
      );
    }
    return { ok: true };
  }

  if (!category) {
    return catalogueFail(400, "CATEGORY_NOT_FOUND", "Category not found.");
  }
  if (category.status !== "active") {
    return catalogueFail(400, "CATEGORY_ARCHIVED", "Category is archived.");
  }
  return { ok: true, update: { categoryId } };
}
