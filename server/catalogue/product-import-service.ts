import { z } from "zod";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { parseCsv, toCsv, PRODUCT_CSV_HEADERS } from "@/lib/catalogue/csv";
import {
  importMappingSchema,
  normalizeCsvWithMapping,
} from "@/lib/catalogue/import-mapping";
import { createProductBodySchema } from "@/lib/validations/catalogue";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";
import { applyProductLifecycle } from "@/server/catalogue/product-lifecycle-service";
import { createProduct, listProducts } from "@/server/catalogue/product-service";
import { createCategory } from "@/server/catalogue/category-service";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";

export const MAX_IMPORT_ROWS = 500;

export const importProductsOptionsSchema = z.object({
  csvText: z.string().min(1).max(2_000_000),
  /** When set, normalize client columns → canonical before CreateProduct. */
  mapping: importMappingSchema.optional(),
  /** Workspace store — authoritative organization source. */
  storeId: z.string().min(1),
  /** Enable imported products in `storeId`. */
  enableForStore: z.boolean().default(false),
  /** After successful create, transition draft → active. */
  activate: z.boolean().default(false),
  /** If category name missing, create as root category. */
  createMissingCategories: z.boolean().default(false),
});

export type ImportProductsOptions = z.infer<typeof importProductsOptionsSchema>;

export type ImportRowResult =
  | { row: number; ok: true; productId: string; skuCode: string; name: string }
  | { row: number; ok: false; error: string; name?: string | undefined };

export type ImportProductsReport = {
  total: number;
  succeeded: number;
  failed: number;
  /** Rows with no name (spacer / subtotal rows) — not products, not failures. */
  skipped: number;
  /** Rows without a SKU whose name already exists in the organization. */
  existing: number;
  results: ImportRowResult[];
};

function parseBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw === "") return defaultValue;
  const v = raw.trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(v)) return true;
  if (["false", "0", "no", "n"].includes(v)) return false;
  throw new Error(`Invalid boolean "${raw}" (use true/false)`);
}

async function resolveCategoryId(
  actor: PolicyUser,
  storeId: string,
  organizationId: string,
  categoryName: string | undefined,
  createMissing: boolean,
  cache: Map<string, string>,
): Promise<string | null | { error: string }> {
  if (!categoryName || categoryName.trim() === "") return null;
  const key = categoryName.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;

  const existing = await prisma.category.findFirst({
    where: {
      organizationId,
      status: "active",
      name: { equals: categoryName.trim(), mode: "insensitive" },
    },
    select: { id: true, name: true },
  });
  if (existing) {
    cache.set(key, existing.id);
    return existing.id;
  }

  if (!createMissing) {
    return {
      error: `Category "${categoryName.trim()}" not found. Create it first or enable createMissingCategories.`,
    };
  }

  const created = await createCategory(actor, {
    storeId,
    name: categoryName.trim(),
    parentId: null,
  });
  if (!created.ok) {
    return { error: created.error };
  }
  cache.set(key, created.category.id);
  return created.category.id;
}

/**
 * Import products via CreateProduct (domain path — no raw bulk inserts).
 * Continues on row errors; returns a per-row report.
 */
export async function importProductsFromCsv(
  actor: PolicyUser,
  options: ImportProductsOptions,
): Promise<{ ok: true; report: ImportProductsReport } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: options.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const workingCsv = (() => {
    if (!options.mapping) return options.csvText;
    const normalized = normalizeCsvWithMapping(options.csvText, {
      columns: options.mapping.columns,
      ...(options.mapping.valueAliases
        ? { valueAliases: options.mapping.valueAliases }
        : {}),
    });
    if (!normalized.ok) {
      return { error: normalized.error } as const;
    }
    return normalized.csvText;
  })();

  if (typeof workingCsv === "object" && "error" in workingCsv) {
    return catalogueFail(400, "IMPORT_INVALID", workingCsv.error);
  }

  const { headers, rows } = parseCsv(workingCsv);
  if (headers.length === 0) {
    return catalogueFail(400, "IMPORT_INVALID", "CSV is empty.");
  }
  if (!headers.includes("name")) {
    return catalogueFail(
      400,
      "IMPORT_INVALID",
      'CSV must include a "name" column (or provide a mapping that maps name).',
    );
  }
  if (rows.length === 0) {
    return catalogueFail(400, "IMPORT_INVALID", "CSV has a header but no data rows.");
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return catalogueFail(
      400,
      "IMPORT_TOO_LARGE",
      `Too many rows (${rows.length}). Maximum is ${MAX_IMPORT_ROWS} per import.`,
    );
  }

  const categoryCache = new Map<string, string>();
  const results: ImportRowResult[] = [];
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  let existing = 0;

  const nameKey = (value: string) =>
    normalizeProductDisplayName(value).toLowerCase();
  const existingNames = new Set(
    (
      await prisma.product.findMany({
        where: { organizationId, status: { not: "archived" } },
        select: { name: true },
      })
    ).map((p) => nameKey(p.name)),
  );

  for (let i = 0; i < rows.length; i++) {
    const rowNum = i + 2; // 1-based file line approx (header = 1)
    const raw = rows[i]!;
    const name = raw.name?.trim() ?? "";
    if (!name) {
      skipped++;
      continue;
    }
    // Without a SKU, the name is the only identity we have; re-imports must not duplicate.
    if (!raw.sku?.trim() && existingNames.has(nameKey(name))) {
      existing++;
      continue;
    }

    try {
      const categoryResult = await resolveCategoryId(
        actor,
        options.storeId,
        organizationId,
        raw.category,
        options.createMissingCategories,
        categoryCache,
      );
      if (categoryResult && typeof categoryResult === "object" && "error" in categoryResult) {
        failed++;
        results.push({
          row: rowNum,
          ok: false,
          error: categoryResult.error,
          ...(name ? { name } : {}),
        });
        continue;
      }

      const typeRaw = (raw.type || "stocked").trim().toLowerCase();
      const type =
        typeRaw === "non_stocked" || typeRaw === "non-stocked"
          ? "non_stocked"
          : typeRaw === "stocked" || typeRaw === ""
            ? "stocked"
            : null;
      if (!type) {
        throw new Error(`Invalid type "${raw.type}" (use stocked|non_stocked)`);
      }

      const trackingRaw = (raw.tracking_policy || raw.tracking || "none")
        .trim()
        .toLowerCase();
      // G5: only "none" is writable until lot/serial enforcement exists.
      if (trackingRaw !== "none") {
        throw new Error(
          trackingRaw === "lot" || trackingRaw === "serial"
            ? `tracking_policy "${trackingRaw}" is not available yet (use none).`
            : `Invalid tracking_policy "${raw.tracking_policy || raw.tracking}" (use none).`,
        );
      }

      const parsed = createProductBodySchema.safeParse({
        name,
        description: raw.description || undefined,
        type,
        categoryId: categoryResult,
        trackingPolicy: trackingRaw,
        isSellable: parseBool(raw.sellable, true),
        isPurchasable: parseBool(raw.purchasable, true),
        skuCode: raw.sku || undefined,
        storeId: options.storeId,
        enableForStore: options.enableForStore,
        // Import owns a separate activate step so a failed activate still
        // keeps the draft row (see options.activate below).
        activate: false,
      });

      if (!parsed.success) {
        throw new Error(
          parsed.error.issues[0]?.message ?? "Invalid product row.",
        );
      }

      const created = await createProduct(actor, parsed.data);
      if (!created.ok) {
        failed++;
        results.push({
          row: rowNum,
          ok: false,
          error: created.error,
          name,
        });
        continue;
      }
      existingNames.add(nameKey(created.product.name));

      if (options.activate) {
        const life = await applyProductLifecycle(actor, created.product.id, {
          storeId: options.storeId,
          action: "activate",
        });
        if (!life.ok) {
          succeeded++;
          results.push({
            row: rowNum,
            ok: true,
            productId: created.product.id,
            skuCode: created.product.skuCode,
            name: `${created.product.name} (left draft: ${life.error})`,
          });
          continue;
        }
      }

      succeeded++;
      results.push({
        row: rowNum,
        ok: true,
        productId: created.product.id,
        skuCode: created.product.skuCode,
        name: created.product.name,
      });
    } catch (e) {
      failed++;
      results.push({
        row: rowNum,
        ok: false,
        error: e instanceof Error ? e.message : "Row failed.",
        ...(name ? { name } : {}),
      });
    }
  }

  return {
    ok: true,
    report: {
      total: rows.length,
      succeeded,
      failed,
      skipped,
      existing,
      results,
    },
  };
}

export async function exportProductsCsv(
  actor: PolicyUser,
  opts: { storeId: string; showAll?: boolean },
): Promise<{ ok: true; csv: string; filename: string } | CatalogueFailure> {
  const listed = await listProducts(
    actor,
    opts.showAll
      ? { storeId: opts.storeId, showAll: true }
      : { storeId: opts.storeId },
  );
  if (!listed.ok) return listed;

  const rows = listed.products.map((p) => ({
    name: p.name,
    sku: p.skuCode,
    description: p.description ?? "",
    type: p.type,
    category: p.categoryName ?? "",
    tracking_policy: p.trackingPolicy,
    sellable: p.isSellable,
    purchasable: p.isPurchasable,
  }));

  const csv = toCsv([...PRODUCT_CSV_HEADERS], rows);
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    csv,
    filename: `bkg-catalogue-${stamp}.csv`,
  };
}
