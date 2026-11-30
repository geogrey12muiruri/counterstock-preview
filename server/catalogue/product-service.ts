import type {
  ProductStatus,
  ProductType,
  TrackingPolicy,
} from "@prisma/client";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { isProductMetadataEditable } from "@/server/catalogue/lifecycle";
import { generateSkuCodeFromName } from "@/server/catalogue/sku-normalize";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";
import type {
  CreateProductBody,
  UpdateProductBody,
} from "@/lib/validations/catalogue";
import { loadCategoryInOrganization } from "@/server/catalogue/catalogue-access";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";
import {
  describeBlockers,
  loadSkuOpenWork,
  typeChangeBlockers,
} from "@/server/catalogue/product-open-work";
import {
  skuHasFractionalBalances,
  skuHasFractionalOpenLineQuantities,
} from "@/server/catalogue/quantity-policy";
import { lockSkusForUpdate } from "@/server/catalogue/sku-lock";
import {
  transitionProductInTx,
  type ProductLifecycleResult,
} from "@/server/catalogue/product-lifecycle-service";
import { findUsedSkuIds, isSkuUsed } from "@/server/catalogue/sku-usage";

export type ProductListRow = {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
  type: ProductType;
  status: ProductStatus;
  categoryId: string | null;
  categoryName: string | null;
  trackingPolicy: TrackingPolicy;
  /** Compatibility field, always `type === "stocked"`; removed with the column (M15). */
  isStockable: boolean;
  isSellable: boolean;
  isPurchasable: boolean;
  skuId: string;
  skuCode: string;
  /** The SKU has stock or document usage; its code can no longer change. */
  skuLocked: boolean;
  storeEnabled: boolean | null;
  salesEnabled: boolean | null;
  purchasingEnabled: boolean | null;
  /** Active-store reorder point from product store config. */
  reorderPoint: number | null;
  /** Active-store sell price when set. */
  unitPrice: number | null;
  hasSellPrice: boolean;
  hasOpeningAnywhere: boolean;
  /** True when any warehouse location is at/below reorder point. */
  belowReorder: boolean;
};

function readinessDefaults(): Pick<
  ProductListRow,
  | "reorderPoint"
  | "unitPrice"
  | "hasSellPrice"
  | "hasOpeningAnywhere"
  | "belowReorder"
> {
  return {
    reorderPoint: null,
    unitPrice: null,
    hasSellPrice: false,
    hasOpeningAnywhere: false,
    belowReorder: false,
  };
}

function dec(n: { toNumber?: () => number } | number | null | undefined): number {
  if (n == null) return 0;
  if (typeof n === "number") return n;
  return Number(n);
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: string }).code === "P2002"
  );
}

async function allocateSkuCode(
  organizationId: string,
  preferred?: string,
  name?: string,
): Promise<string> {
  if (preferred) {
    const clash = await prisma.sku.findFirst({
      where: { organizationId, code: preferred },
    });
    if (clash) {
      throw Object.assign(new Error("SKU_CLASH"), { code: "SKU_CLASH" });
    }
    return preferred;
  }

  const baseName = name ?? "ITEM";
  for (let i = 0; i < 8; i++) {
    const salt =
      i === 0 ? "" : Math.random().toString(36).slice(2, 6).toUpperCase();
    const code = generateSkuCodeFromName(baseName, salt);
    const clash = await prisma.sku.findFirst({
      where: { organizationId, code },
    });
    if (!clash) return code;
  }
  return generateSkuCodeFromName(baseName, Date.now().toString(36).toUpperCase());
}

export async function listProducts(
  actor: PolicyUser,
  opts: {
    storeId: string;
    showAll?: boolean;
  },
): Promise<{ ok: true; products: ProductListRow[] } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: opts.storeId,
    need: "catalog.read",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;

  const products = await prisma.product.findMany({
    where: {
      organizationId,
      ...(opts.showAll
        ? {}
        : {
            storeConfigs: {
              some: { storeId: opts.storeId, enabled: true },
            },
          }),
    },
    orderBy: [{ name: "asc" }],
    include: {
      category: { select: { name: true } },
      sku: true,
      storeConfigs: {
        where: { storeId: opts.storeId },
        take: 1,
      },
    },
  });

  const skuIds = products.flatMap((p) => (p.sku ? [p.sku.id] : []));
  const usedSkuIds = await findUsedSkuIds(prisma, skuIds);

  const warehouses = await prisma.warehouse.findMany({
    where: { storeId: opts.storeId },
    select: { id: true },
  });
  const warehouseIds = warehouses.map((w) => w.id);

  const [prices, openings, balances] = await Promise.all([
    skuIds.length === 0
      ? Promise.resolve([])
      : prisma.storeSkuSellPrice.findMany({
          where: { storeId: opts.storeId, skuId: { in: skuIds } },
          select: { skuId: true, unitPrice: true },
        }),
    skuIds.length === 0 || warehouseIds.length === 0
      ? Promise.resolve([])
      : prisma.stockMovement.findMany({
          where: {
            warehouseId: { in: warehouseIds },
            skuId: { in: skuIds },
            movementType: "OPENING_STOCK",
          },
          select: { skuId: true },
          distinct: ["skuId"],
        }),
    skuIds.length === 0 || warehouseIds.length === 0
      ? Promise.resolve([])
      : prisma.inventoryBalance.findMany({
          where: {
            warehouseId: { in: warehouseIds },
            skuId: { in: skuIds },
          },
          select: {
            skuId: true,
            quantityOnHand: true,
          },
        }),
  ]);

  const priceBySku = new Map(
    prices.map((p) => [p.skuId, dec(p.unitPrice)] as const),
  );
  const openingSkuIds = new Set(openings.map((o) => o.skuId));
  // Per-location low: any warehouse balance at/below reorder.
  const lowSkuIds = new Set<string>();
  const reorderBySku = new Map<string, number | null>();
  for (const p of products) {
    if (!p.sku) continue;
    const rp =
      p.storeConfigs[0]?.reorderPoint != null
        ? dec(p.storeConfigs[0].reorderPoint)
        : null;
    reorderBySku.set(p.sku.id, rp);
  }
  for (const bal of balances) {
    const rp = reorderBySku.get(bal.skuId) ?? null;
    const onHand = dec(bal.quantityOnHand);
    if (onHand > 0 && rp != null && onHand <= rp) {
      lowSkuIds.add(bal.skuId);
    }
  }

  return {
    ok: true,
    products: products
      .filter((p) => p.sku)
      .map((p) => {
        const cfg = p.storeConfigs[0] ?? null;
        const skuId = p.sku!.id;
        const unitPrice = priceBySku.get(skuId) ?? null;
        const reorderPoint =
          cfg?.reorderPoint != null ? dec(cfg.reorderPoint) : null;
        return {
          id: p.id,
          name: p.name,
          description: p.description,
          brand: p.brand,
          unitLabel: p.unitLabel,
          quantityMode: p.quantityMode,
          type: p.type,
          status: p.status,
          categoryId: p.categoryId,
          categoryName: p.category?.name ?? null,
          trackingPolicy: p.trackingPolicy,
          isStockable: p.type === "stocked",
          isSellable: p.isSellable,
          isPurchasable: p.isPurchasable,
          skuId,
          skuCode: p.sku!.code,
          skuLocked: usedSkuIds.has(skuId),
          storeEnabled: cfg ? cfg.enabled : null,
          salesEnabled: cfg ? cfg.salesEnabled : null,
          purchasingEnabled: cfg ? cfg.purchasingEnabled : null,
          reorderPoint,
          unitPrice,
          hasSellPrice: unitPrice != null,
          hasOpeningAnywhere: openingSkuIds.has(skuId),
          belowReorder: lowSkuIds.has(skuId),
        };
      }),
  };
}

export async function createProduct(
  actor: PolicyUser,
  input: CreateProductBody,
): Promise<{ ok: true; product: ProductListRow } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const enableStoreId = input.enableForStore ? input.storeId : null;

  if (input.categoryId) {
    const cat = await loadCategoryInOrganization(
      input.categoryId,
      organizationId,
    );
    if (!cat) {
      return catalogueFail(400, "CATEGORY_NOT_FOUND", "Category not found.");
    }
    if (cat.status === "archived") {
      return catalogueFail(400, "CATEGORY_ARCHIVED", "Category is archived.");
    }
  }

  let skuCode: string;
  const displayName = normalizeProductDisplayName(input.name);
  try {
    skuCode = await allocateSkuCode(organizationId, input.skuCode, displayName);
  } catch (e) {
    if ((e as { code?: string }).code === "SKU_CLASH") {
      return catalogueFail(409, "SKU_CODE_TAKEN", "SKU code already in use.");
    }
    return catalogueFail(500, "INTERNAL_ERROR", "Could not allocate SKU.");
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          organizationId,
          name: displayName,
          description: input.description ?? null,
          brand: input.brand ? input.brand : null,
          unitLabel: input.unitLabel ? input.unitLabel : null,
          quantityMode: input.quantityMode ?? "discrete",
          type: input.type,
          categoryId: input.categoryId ?? null,
          trackingPolicy: input.trackingPolicy,
          isStockable: input.isStockable,
          isSellable: input.isSellable,
          isPurchasable: input.isPurchasable,
          status: "draft",
          sku: {
            create: { code: skuCode },
          },
          ...(enableStoreId
            ? {
                storeConfigs: {
                  create: {
                    storeId: enableStoreId,
                    enabled: true,
                    salesEnabled: true,
                    purchasingEnabled: true,
                  },
                },
              }
            : {}),
        },
        include: {
          category: { select: { name: true } },
          sku: true,
          storeConfigs: { where: { storeId: input.storeId }, take: 1 },
        },
      });

      let status = product.status;
      if (input.activate) {
        const life = await transitionProductInTx(tx, organizationId, product.id, {
          action: "activate",
        });
        if (!life.ok) {
          throw Object.assign(new Error(life.error), {
            catalogueFailure: life,
          });
        }
        status = life.status;
      }

      return { product, status };
    });

    const cfg = created.product.storeConfigs[0] ?? null;

    return {
      ok: true,
      product: {
        id: created.product.id,
        name: created.product.name,
        description: created.product.description,
        brand: created.product.brand,
        unitLabel: created.product.unitLabel,
        quantityMode: created.product.quantityMode,
        type: created.product.type,
        status: created.status,
        categoryId: created.product.categoryId,
        categoryName: created.product.category?.name ?? null,
        trackingPolicy: created.product.trackingPolicy,
        isStockable: created.product.type === "stocked",
        isSellable: created.product.isSellable,
        isPurchasable: created.product.isPurchasable,
        skuId: created.product.sku!.id,
        skuCode: created.product.sku!.code,
        skuLocked: false,
        storeEnabled: cfg?.enabled ?? null,
        salesEnabled: cfg?.salesEnabled ?? null,
        purchasingEnabled: cfg?.purchasingEnabled ?? null,
        ...readinessDefaults(),
        reorderPoint:
          cfg?.reorderPoint != null ? dec(cfg.reorderPoint) : null,
      },
    };
  } catch (err) {
    const lifeFail = (err as { catalogueFailure?: ProductLifecycleResult })
      .catalogueFailure;
    if (lifeFail && lifeFail.ok === false) return lifeFail;
    if (isUniqueViolation(err)) {
      return catalogueFail(409, "SKU_CODE_TAKEN", "SKU code already in use.");
    }
    return catalogueFail(500, "INTERNAL_ERROR", "Could not create product.");
  }
}

export async function updateProduct(
  actor: PolicyUser,
  productId: string,
  input: UpdateProductBody,
): Promise<{ ok: true; product: ProductListRow } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const existing = await prisma.product.findFirst({
    where: { id: productId, organizationId },
    include: { sku: true },
  });
  if (!existing || !existing.sku) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }
  if (!isProductMetadataEditable(existing.status)) {
    return catalogueFail(
      400,
      "PRODUCT_NOT_EDITABLE",
      `Cannot edit product metadata while status is ${existing.status}.`,
    );
  }

  if (input.categoryId) {
    const cat = await loadCategoryInOrganization(
      input.categoryId,
      organizationId,
    );
    if (!cat) {
      return catalogueFail(400, "CATEGORY_NOT_FOUND", "Category not found.");
    }
    if (cat.status === "archived") {
      return catalogueFail(400, "CATEGORY_ARCHIVED", "Category is archived.");
    }
  }

  const skuId = existing.sku.id;
  try {
    return await prisma.$transaction(async (tx) => {
      // Same lock as lifecycle (Sku → Product): status and type are re-read
      // under it, and a type change cannot interleave with stock or commitments.
      await lockSkusForUpdate(tx, [skuId]);
      const current = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: {
          status: true,
          type: true,
          trackingPolicy: true,
          quantityMode: true,
        },
      });
      if (!isProductMetadataEditable(current.status)) {
        return catalogueFail(
          400,
          "PRODUCT_NOT_EDITABLE",
          `Cannot edit product metadata while status is ${current.status}.`,
        );
      }

      const nextType = input.type ?? current.type;
      const isStockable = nextType === "stocked";
      if (input.isStockable !== undefined && input.isStockable !== isStockable) {
        return catalogueFail(
          400,
          "VALIDATION_FAILED",
          "isStockable is derived from type and cannot contradict it.",
        );
      }
      if (nextType !== current.type) {
        const work = await loadSkuOpenWork(tx, organizationId, [skuId]);
        const blockers = typeChangeBlockers(work, current.type, nextType);
        if (blockers.length > 0) {
          return catalogueFail(
            409,
            "TYPE_CHANGE_BLOCKED",
            `Cannot change type to ${nextType}: ${describeBlockers(work, blockers)}.`,
            { blockers, ...work },
          );
        }
      }

      const nextQuantityMode = input.quantityMode ?? current.quantityMode;
      // measured → discrete: never mutate or round existing stock. Block when
      // any balance or open document line would violate the discrete invariant.
      if (
        current.quantityMode === "measured" &&
        nextQuantityMode === "discrete"
      ) {
        const [fractionalBalances, fractionalOpenLines] = await Promise.all([
          skuHasFractionalBalances(tx, organizationId, [skuId]),
          skuHasFractionalOpenLineQuantities(tx, organizationId, [skuId]),
        ]);
        if (fractionalBalances || fractionalOpenLines) {
          return catalogueFail(
            409,
            "QUANTITY_MODE_CHANGE_BLOCKED",
            "Cannot switch to whole-unit selling while fractional stock or open document quantities exist. Clear or adjust those quantities first; balances are not rounded automatically.",
            {
              fractionalBalances,
              fractionalOpenLines,
              from: current.quantityMode,
              to: nextQuantityMode,
            },
          );
        }
      }

      const trackingPolicy = isStockable
        ? (input.trackingPolicy ?? current.trackingPolicy)
        : "none";

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          ...(input.name !== undefined
            ? { name: normalizeProductDisplayName(input.name) }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.brand !== undefined ? { brand: input.brand } : {}),
          ...(input.unitLabel !== undefined ? { unitLabel: input.unitLabel } : {}),
          ...(input.quantityMode !== undefined
            ? { quantityMode: input.quantityMode }
            : {}),
          type: nextType,
          ...(input.categoryId !== undefined
            ? { categoryId: input.categoryId }
            : {}),
          trackingPolicy,
          isStockable,
          ...(input.isSellable !== undefined
            ? { isSellable: input.isSellable }
            : {}),
          ...(input.isPurchasable !== undefined
            ? { isPurchasable: input.isPurchasable }
            : {}),
        },
        include: {
          category: { select: { name: true } },
          sku: true,
        },
      });

      return {
        ok: true as const,
        product: {
          id: updated.id,
          name: updated.name,
          description: updated.description,
          brand: updated.brand,
          unitLabel: updated.unitLabel,
          quantityMode: updated.quantityMode,
          type: updated.type,
          status: updated.status,
          categoryId: updated.categoryId,
          categoryName: updated.category?.name ?? null,
          trackingPolicy: updated.trackingPolicy,
          isStockable: updated.type === "stocked",
          isSellable: updated.isSellable,
          isPurchasable: updated.isPurchasable,
          skuId: updated.sku!.id,
          skuCode: updated.sku!.code,
          skuLocked: await isSkuUsed(tx, updated.sku!.id),
          storeEnabled: null,
          salesEnabled: null,
          purchasingEnabled: null,
          ...readinessDefaults(),
        },
      };
    });
  } catch {
    return catalogueFail(500, "INTERNAL_ERROR", "Could not update product.");
  }
}

export async function changeSkuCode(
  actor: PolicyUser,
  productId: string,
  input: { storeId: string; code: string },
): Promise<{ ok: true; skuCode: string } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const code = input.code;
  const product = await prisma.product.findFirst({
    where: { id: productId, organizationId },
    include: { sku: true },
  });
  if (!product?.sku) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }
  const skuId = product.sku.id;

  try {
    return await prisma.$transaction(async (tx) => {
      await lockSkusForUpdate(tx, [skuId]);

      const current = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: { status: true },
      });
      if (current.status !== "draft" && current.status !== "active") {
        return catalogueFail(
          400,
          "PRODUCT_NOT_EDITABLE",
          "SKU can only be changed while product is draft or active.",
        );
      }

      if (await isSkuUsed(tx, skuId)) {
        return catalogueFail(
          409,
          "SKU_CODE_LOCKED",
          "This SKU code is locked because it has been used in stock or documents.",
        );
      }

      await tx.sku.update({ where: { id: skuId }, data: { code } });
      return { ok: true as const, skuCode: code };
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return catalogueFail(409, "SKU_CODE_TAKEN", "SKU code already in use.");
    }
    return catalogueFail(400, "SKU_CODE_INVALID", "Could not change SKU.");
  }
}
