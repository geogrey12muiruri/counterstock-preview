import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import type { z } from "zod";
import type {
  enableProductForStoreBodySchema,
  updateStoreConfigBodySchema,
} from "@/lib/validations/catalogue";
import { loadProductInOrganization } from "@/server/catalogue/catalogue-access";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";

type EnableBody = z.infer<typeof enableProductForStoreBodySchema>;
type UpdateConfigBody = z.infer<typeof updateStoreConfigBodySchema>;

export type StoreConfigRow = {
  id: string;
  productId: string;
  storeId: string;
  enabled: boolean;
  salesEnabled: boolean;
  purchasingEnabled: boolean;
  reorderPoint: string | null;
  reorderQuantity: string | null;
};

function decimalToString(
  value: { toString(): string } | null | undefined,
): string | null {
  if (value == null) return null;
  return value.toString();
}

function toRow(config: {
  id: string;
  productId: string;
  storeId: string;
  enabled: boolean;
  salesEnabled: boolean;
  purchasingEnabled: boolean;
  reorderPoint: { toString(): string } | null;
  reorderQuantity: { toString(): string } | null;
}): StoreConfigRow {
  return {
    id: config.id,
    productId: config.productId,
    storeId: config.storeId,
    enabled: config.enabled,
    salesEnabled: config.salesEnabled,
    purchasingEnabled: config.purchasingEnabled,
    reorderPoint: decimalToString(config.reorderPoint),
    reorderQuantity: decimalToString(config.reorderQuantity),
  };
}

export async function enableProductForStore(
  actor: PolicyUser,
  productId: string,
  input: EnableBody,
): Promise<{ ok: true; config: StoreConfigRow } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const product = await loadProductInOrganization(productId, ctx.organizationId);
  if (!product) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const config = await prisma.productStoreConfiguration.upsert({
    where: {
      productId_storeId: { productId, storeId: input.storeId },
    },
    create: {
      organizationId: ctx.organizationId,
      productId,
      storeId: input.storeId,
      enabled: input.enabled,
      salesEnabled: input.salesEnabled,
      purchasingEnabled: input.purchasingEnabled,
    },
    update: {
      enabled: input.enabled,
      salesEnabled: input.salesEnabled,
      purchasingEnabled: input.purchasingEnabled,
    },
  });

  return { ok: true, config: toRow(config) };
}

export async function disableProductForStore(
  actor: PolicyUser,
  productId: string,
  storeId: string,
): Promise<{ ok: true; config: StoreConfigRow } | CatalogueFailure> {
  return enableProductForStore(actor, productId, {
    storeId,
    enabled: false,
    salesEnabled: false,
    purchasingEnabled: false,
  });
}

export async function updateProductStoreConfiguration(
  actor: PolicyUser,
  productId: string,
  storeId: string,
  input: UpdateConfigBody,
): Promise<{ ok: true; config: StoreConfigRow } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const product = await loadProductInOrganization(productId, ctx.organizationId);
  if (!product) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const existing = await prisma.productStoreConfiguration.findUnique({
    where: { productId_storeId: { productId, storeId } },
  });
  if (!existing) {
    return catalogueFail(
      404,
      "NOT_ENABLED_IN_STORE",
      "Store configuration not found. Enable the product for this store first.",
    );
  }

  const config = await prisma.productStoreConfiguration.update({
    where: { id: existing.id },
    data: {
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.salesEnabled !== undefined
        ? { salesEnabled: input.salesEnabled }
        : {}),
      ...(input.purchasingEnabled !== undefined
        ? { purchasingEnabled: input.purchasingEnabled }
        : {}),
      ...(input.reorderPoint !== undefined
        ? { reorderPoint: input.reorderPoint }
        : {}),
      ...(input.reorderQuantity !== undefined
        ? { reorderQuantity: input.reorderQuantity }
        : {}),
    },
  });

  return { ok: true, config: toRow(config) };
}

export async function getProductStoreConfiguration(
  actor: PolicyUser,
  productId: string,
  storeId: string,
): Promise<{ ok: true; config: StoreConfigRow | null } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId,
    need: "catalog.read",
  });
  if (!ctx.ok) return ctx;

  const product = await loadProductInOrganization(productId, ctx.organizationId);
  if (!product) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const config = await prisma.productStoreConfiguration.findUnique({
    where: { productId_storeId: { productId, storeId } },
  });
  return { ok: true, config: config ? toRow(config) : null };
}
