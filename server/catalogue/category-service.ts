import type { CategoryStatus } from "@prisma/client";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import {
  isSiblingNameTaken,
  wouldCreateCategoryCycle,
} from "@/server/catalogue/category-tree";
import { loadCategoryInOrganization } from "@/server/catalogue/catalogue-access";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";
import type {
  createCategoryBodySchema,
  moveCategoryBodySchema,
  updateCategoryBodySchema,
} from "@/lib/validations/catalogue";
import type { z } from "zod";

type CreateCategoryBody = z.infer<typeof createCategoryBodySchema>;
type UpdateCategoryBody = z.infer<typeof updateCategoryBodySchema>;
type MoveCategoryBody = z.infer<typeof moveCategoryBodySchema>;

export type CategoryRow = {
  id: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  status: CategoryStatus;
  sortOrder: number;
  productCount: number;
};

type CategoryResult = { ok: true; category: CategoryRow } | CatalogueFailure;

const categoryInclude = {
  parent: { select: { name: true } },
  _count: { select: { products: true } },
} as const;

function toRow(r: {
  id: string;
  name: string;
  parentId: string | null;
  parent: { name: string } | null;
  status: CategoryStatus;
  sortOrder: number;
  _count: { products: number };
}): CategoryRow {
  return {
    id: r.id,
    name: r.name,
    parentId: r.parentId,
    parentName: r.parent?.name ?? null,
    status: r.status,
    sortOrder: r.sortOrder,
    productCount: r._count.products,
  };
}

export async function listCategories(
  actor: PolicyUser,
  opts: { includeArchived?: boolean; storeId: string | null | undefined },
): Promise<{ ok: true; categories: CategoryRow[] } | CatalogueFailure> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: opts.storeId,
    need: "catalog.read",
  });
  if (!ctx.ok) return ctx;

  const rows = await prisma.category.findMany({
    where: {
      organizationId: ctx.organizationId,
      ...(opts.includeArchived ? {} : { status: "active" as const }),
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: categoryInclude,
  });

  return { ok: true, categories: rows.map(toRow) };
}

export async function createCategory(
  actor: PolicyUser,
  input: CreateCategoryBody,
): Promise<CategoryResult> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const parentId = input.parentId ?? null;
  if (parentId) {
    const parent = await loadCategoryInOrganization(parentId, organizationId);
    if (!parent) {
      return catalogueFail(404, "CATEGORY_NOT_FOUND", "Parent category not found.");
    }
    if (parent.status === "archived") {
      return catalogueFail(
        400,
        "CATEGORY_ARCHIVED",
        "Cannot nest under an archived category.",
      );
    }
  }

  const siblings = await prisma.category.findMany({
    where: { organizationId, parentId },
    select: { id: true, name: true },
  });
  if (isSiblingNameTaken(siblings, input.name)) {
    return catalogueFail(
      409,
      "CATEGORY_NAME_TAKEN",
      "A category with this name already exists at this level.",
    );
  }

  const created = await prisma.category.create({
    data: {
      organizationId,
      name: input.name,
      parentId,
      sortOrder: input.sortOrder ?? 0,
    },
    include: categoryInclude,
  });

  return { ok: true, category: toRow(created) };
}

export async function updateCategory(
  actor: PolicyUser,
  categoryId: string,
  input: UpdateCategoryBody,
): Promise<CategoryResult> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const existing = await loadCategoryInOrganization(categoryId, organizationId);
  if (!existing) {
    return catalogueFail(404, "CATEGORY_NOT_FOUND", "Category not found.");
  }
  if (existing.status === "archived") {
    return catalogueFail(
      400,
      "CATEGORY_ARCHIVED",
      "Cannot edit an archived category.",
    );
  }

  if (input.name && input.name !== existing.name) {
    const siblings = await prisma.category.findMany({
      where: { organizationId, parentId: existing.parentId },
      select: { id: true, name: true },
    });
    if (isSiblingNameTaken(siblings, input.name, categoryId)) {
      return catalogueFail(
        409,
        "CATEGORY_NAME_TAKEN",
        "A category with this name already exists at this level.",
      );
    }
  }

  const updated = await prisma.category.update({
    where: { id: categoryId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    },
    include: categoryInclude,
  });

  return { ok: true, category: toRow(updated) };
}

export async function moveCategory(
  actor: PolicyUser,
  categoryId: string,
  input: MoveCategoryBody,
): Promise<CategoryResult> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const existing = await loadCategoryInOrganization(categoryId, organizationId);
  if (!existing) {
    return catalogueFail(404, "CATEGORY_NOT_FOUND", "Category not found.");
  }

  const newParentId = input.parentId;
  if (newParentId) {
    const parent = await loadCategoryInOrganization(newParentId, organizationId);
    if (!parent) {
      return catalogueFail(404, "CATEGORY_NOT_FOUND", "Parent category not found.");
    }
  }

  const all = await prisma.category.findMany({
    where: { organizationId },
    select: { id: true, parentId: true },
  });
  if (wouldCreateCategoryCycle(all, categoryId, newParentId)) {
    return catalogueFail(
      400,
      "CATEGORY_CYCLE",
      "Cannot move category under its own descendant.",
    );
  }

  const siblings = await prisma.category.findMany({
    where: { organizationId, parentId: newParentId },
    select: { id: true, name: true },
  });
  if (isSiblingNameTaken(siblings, existing.name, categoryId)) {
    return catalogueFail(
      409,
      "CATEGORY_NAME_TAKEN",
      "A category with this name already exists under the new parent.",
    );
  }

  const updated = await prisma.category.update({
    where: { id: categoryId },
    data: { parentId: newParentId },
    include: categoryInclude,
  });

  return { ok: true, category: toRow(updated) };
}

export async function archiveCategory(
  actor: PolicyUser,
  categoryId: string,
  input: { storeId: string },
): Promise<CategoryResult> {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const organizationId = ctx.organizationId;
  const existing = await prisma.category.findFirst({
    where: { id: categoryId, organizationId },
    include: { _count: { select: { children: true } } },
  });
  if (!existing) {
    return catalogueFail(404, "CATEGORY_NOT_FOUND", "Category not found.");
  }
  if (existing.status === "archived") {
    return catalogueFail(400, "CATEGORY_ARCHIVED", "Category is already archived.");
  }
  if (existing._count.children > 0) {
    return catalogueFail(
      400,
      "CATEGORY_HAS_ACTIVE_CHILDREN",
      "Archive or move child categories first.",
    );
  }

  const updated = await prisma.category.update({
    where: { id: categoryId },
    data: { status: "archived" },
    include: categoryInclude,
  });

  return { ok: true, category: toRow(updated) };
}
