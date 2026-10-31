import { z } from "zod";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import {
  importMappingSchema,
  type ImportMapping,
} from "@/lib/catalogue/import-mapping";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";

export const saveMappingProfileSchema = z.object({
  storeId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  mapping: importMappingSchema,
});

export type MappingProfileListItem = {
  id: string;
  name: string;
  storeId: string;
  mapping: ImportMapping;
  updatedAt: string;
};

function asImportMapping(raw: unknown): ImportMapping {
  const parsed = importMappingSchema.safeParse(raw);
  if (!parsed.success) {
    return { columns: {} };
  }
  const mapping: ImportMapping = { columns: parsed.data.columns };
  if (parsed.data.valueAliases) {
    mapping.valueAliases = parsed.data.valueAliases as NonNullable<
      ImportMapping["valueAliases"]
    >;
  }
  return mapping;
}

export async function listMappingProfiles(
  actor: PolicyUser,
  storeId: string,
): Promise<{ ok: true; profiles: MappingProfileListItem[] } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const rows = await prisma.catalogueImportMappingProfile.findMany({
    where: { storeId },
    orderBy: { updatedAt: "desc" },
  });

  return {
    ok: true,
    profiles: rows.map((r) => ({
      id: r.id,
      name: r.name,
      storeId: r.storeId,
      mapping: asImportMapping(r.mapping),
      updatedAt: r.updatedAt.toISOString(),
    })),
  };
}

export async function upsertMappingProfile(
  actor: PolicyUser,
  input: z.infer<typeof saveMappingProfileSchema>,
): Promise<{ ok: true; profile: MappingProfileListItem } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;
  if (!input.mapping.columns.name) {
    return catalogueFail(
      400,
      "VALIDATION_FAILED",
      'Profile mapping must include a "name" column.',
    );
  }

  const mappingJson = {
    columns: input.mapping.columns,
    ...(input.mapping.valueAliases
      ? { valueAliases: input.mapping.valueAliases }
      : {}),
  };

  const row = await prisma.catalogueImportMappingProfile.upsert({
    where: {
      storeId_name: { storeId: input.storeId, name: input.name },
    },
    create: {
      storeId: input.storeId,
      name: input.name,
      mapping: mappingJson,
    },
    update: { mapping: mappingJson },
  });

  return {
    ok: true,
    profile: {
      id: row.id,
      name: row.name,
      storeId: row.storeId,
      mapping: asImportMapping(row.mapping),
      updatedAt: row.updatedAt.toISOString(),
    },
  };
}

export async function deleteMappingProfile(
  actor: PolicyUser,
  id: string,
): Promise<{ ok: true } | CatalogueFailure> {
  const existing = await prisma.catalogueImportMappingProfile.findUnique({
    where: { id },
  });
  if (!existing) {
    return catalogueFail(404, "NOT_FOUND", "Profile not found.");
  }
  const ctx = await resolveCatalogueContext(actor, {
    storeId: existing.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) {
    return ctx.status === 403 || ctx.code === "STORE_NOT_FOUND"
      ? catalogueFail(404, "NOT_FOUND", "Profile not found.")
      : ctx;
  }

  await prisma.catalogueImportMappingProfile.delete({ where: { id } });
  return { ok: true };
}
