/**
 * Organization-scoped catalogue loaders. Callers obtain `organizationId` from
 * `resolveCatalogueContext` (store-derived) — never from client input.
 */

import { prisma } from "@/server/db/client";

export function assertSameOrganization(
  leftOrganizationId: string,
  rightOrganizationId: string,
): boolean {
  return leftOrganizationId === rightOrganizationId;
}

export async function loadCategoryInOrganization(
  categoryId: string,
  organizationId: string,
): Promise<{ id: string; organizationId: string; status: string; parentId: string | null; name: string } | null> {
  const row = await prisma.category.findFirst({
    where: { id: categoryId, organizationId },
    select: {
      id: true,
      organizationId: true,
      status: true,
      parentId: true,
      name: true,
    },
  });
  return row;
}

export async function loadProductInOrganization(
  productId: string,
  organizationId: string,
): Promise<{
  id: string;
  organizationId: string;
  status: string;
  categoryId: string | null;
} | null> {
  return prisma.product.findFirst({
    where: { id: productId, organizationId },
    select: {
      id: true,
      organizationId: true,
      status: true,
      categoryId: true,
    },
  });
}
