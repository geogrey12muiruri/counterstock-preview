import type { BarcodeSource, BarcodeSymbology, Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import {
  symbologyForRegistration,
  type RegisterProductBarcodeBody,
  type ResolveBarcodeQuery,
} from "@/lib/validations/barcode";
import { normalizeBarcodeValue } from "@/lib/barcode/normalize";
import { prisma } from "@/server/db/client";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { canInStore } from "@/server/tenancy/store-access";

export type ProductBarcodeRow = {
  id: string;
  value: string;
  symbology: BarcodeSymbology;
  source: BarcodeSource;
  skuId: string;
  createdAt: string;
  updatedAt: string;
};

export type ResolvedBarcodeItem = {
  barcodeId: string;
  value: string;
  symbology: BarcodeSymbology;
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  quantityMode: "discrete" | "measured";
  unitLabel: string | null;
  productStatus: string;
  productType: "stocked" | "non_stocked";
};

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: string }).code === "P2002"
  );
}

function mapRow(row: {
  id: string;
  value: string;
  symbology: BarcodeSymbology;
  source: BarcodeSource;
  skuId: string;
  createdAt: Date;
  updatedAt: Date;
}): ProductBarcodeRow {
  return {
    id: row.id,
    value: row.value,
    symbology: row.symbology,
    source: row.source,
    skuId: row.skuId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Authoritative barcode → catalogue resolution.
 * Never creates products. Org isolation is via organizationId on the row.
 */
export async function resolveBarcode(
  actor: PolicyUser,
  query: ResolveBarcodeQuery,
): Promise<
  | { ok: true; item: ResolvedBarcodeItem }
  | { ok: false; status: number; code: string; error: string }
> {
  const permission =
    query.purpose === "pos"
      ? "pos.checkout"
      : query.purpose === "inventory"
        ? "stock.read"
        : "catalog.read";

  if (!(await canInStore(actor, permission, query.storeId))) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "Forbidden" };
  }

  const store = await prisma.store.findUnique({
    where: { id: query.storeId },
    select: { organizationId: true },
  });
  if (!store) {
    return {
      ok: false,
      status: 404,
      code: "STORE_NOT_FOUND",
      error: "Store not found.",
    };
  }

  const value = normalizeBarcodeValue(query.value);
  const row = await prisma.productBarcode.findUnique({
    where: {
      organizationId_value: {
        organizationId: store.organizationId,
        value,
      },
    },
    select: {
      id: true,
      value: true,
      symbology: true,
      sku: {
        select: {
          id: true,
          code: true,
          product: {
            select: {
              id: true,
              name: true,
              status: true,
              type: true,
              quantityMode: true,
              unitLabel: true,
            },
          },
        },
      },
    },
  });

  if (!row) {
    return {
      ok: false,
      status: 404,
      code: "BARCODE_NOT_FOUND",
      error: "No catalogue item is registered for this barcode.",
    };
  }

  return {
    ok: true,
    item: {
      barcodeId: row.id,
      value: row.value,
      symbology: row.symbology,
      skuId: row.sku.id,
      skuCode: row.sku.code,
      productId: row.sku.product.id,
      productName: row.sku.product.name,
      quantityMode: row.sku.product.quantityMode,
      unitLabel: row.sku.product.unitLabel,
      productStatus: row.sku.product.status,
      productType: row.sku.product.type,
    },
  };
}

/** Lookup helper for POS search — org-scoped, no permission check (caller gates). */
export async function findSkuIdByBarcode(
  db: Prisma.TransactionClient | typeof prisma,
  organizationId: string,
  rawValue: string,
): Promise<string | null> {
  const value = normalizeBarcodeValue(rawValue);
  if (!value) return null;
  const row = await db.productBarcode.findUnique({
    where: {
      organizationId_value: { organizationId, value },
    },
    select: { skuId: true },
  });
  return row?.skuId ?? null;
}

export async function listProductBarcodes(
  actor: PolicyUser,
  productId: string,
  storeId: string,
): Promise<{ ok: true; barcodes: ProductBarcodeRow[] } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId,
    need: "catalog.read",
  });
  if (!ctx.ok) return ctx;

  const product = await prisma.product.findFirst({
    where: { id: productId, organizationId: ctx.organizationId },
    select: { sku: { select: { id: true } } },
  });
  if (!product?.sku) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const rows = await prisma.productBarcode.findMany({
    where: {
      organizationId: ctx.organizationId,
      skuId: product.sku.id,
    },
    orderBy: { createdAt: "asc" },
  });

  return { ok: true, barcodes: rows.map(mapRow) };
}

export async function registerProductBarcode(
  actor: PolicyUser,
  productId: string,
  input: RegisterProductBarcodeBody,
): Promise<{ ok: true; barcode: ProductBarcodeRow } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const product = await prisma.product.findFirst({
    where: { id: productId, organizationId: ctx.organizationId },
    select: {
      id: true,
      status: true,
      sku: { select: { id: true } },
    },
  });
  if (!product?.sku) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const value = normalizeBarcodeValue(input.value);
  const symbology = symbologyForRegistration(value, input.symbology);
  const source = input.source ?? "MANUAL";

  const existing = await prisma.productBarcode.findUnique({
    where: {
      organizationId_value: {
        organizationId: ctx.organizationId,
        value,
      },
    },
    select: {
      id: true,
      skuId: true,
      sku: { select: { code: true, product: { select: { name: true } } } },
    },
  });
  if (existing) {
    if (existing.skuId === product.sku.id) {
      return catalogueFail(
        409,
        "BARCODE_ALREADY_REGISTERED",
        "This barcode is already registered on this product.",
        { barcodeId: existing.id },
      );
    }
    return catalogueFail(
      409,
      "BARCODE_CONFLICT",
      `This barcode is already linked to ${existing.sku.product.name} (${existing.sku.code}).`,
      {
        conflictingSkuId: existing.skuId,
        conflictingSkuCode: existing.sku.code,
      },
    );
  }

  try {
    const created = await prisma.productBarcode.create({
      data: {
        organizationId: ctx.organizationId,
        skuId: product.sku.id,
        value,
        symbology,
        source,
      },
    });
    return { ok: true, barcode: mapRow(created) };
  } catch (err) {
    if (isUniqueViolation(err)) {
      return catalogueFail(
        409,
        "BARCODE_CONFLICT",
        "This barcode was registered by another request. Refresh and try again.",
      );
    }
    return catalogueFail(500, "INTERNAL_ERROR", "Could not register barcode.");
  }
}

export async function removeProductBarcode(
  actor: PolicyUser,
  productId: string,
  barcodeId: string,
  storeId: string,
): Promise<{ ok: true } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const product = await prisma.product.findFirst({
    where: { id: productId, organizationId: ctx.organizationId },
    select: { sku: { select: { id: true } } },
  });
  if (!product?.sku) {
    return catalogueFail(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }

  const result = await prisma.productBarcode.deleteMany({
    where: {
      id: barcodeId,
      organizationId: ctx.organizationId,
      skuId: product.sku.id,
    },
  });
  if (result.count === 0) {
    return catalogueFail(404, "BARCODE_NOT_FOUND", "Barcode not found.");
  }
  return { ok: true };
}
