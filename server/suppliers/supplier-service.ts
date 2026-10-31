import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type {
  CreateSupplierBody,
  SupplierListQuery,
  UpdateSupplierBody,
} from "@/lib/validations/supplier";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import { denyIfCannotAccessStore } from "@/server/tenancy/operational-access";

export type SupplierRow = {
  id: string;
  storeId: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
};

function mapSupplier(row: {
  id: string;
  storeId: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): SupplierRow {
  return {
    id: row.id,
    storeId: row.storeId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type SupplierListResult =
  | { ok: true; items: SupplierRow[]; total: number }
  | { ok: false; status: number; error: string };

export type SupplierMutationResult =
  | { ok: true; supplier: SupplierRow }
  | { ok: false; status: number; error: string };

export async function listSuppliers(
  actor: PolicyUser,
  storeId: string,
  query: SupplierListQuery,
): Promise<SupplierListResult> {
  if (!(await canInStore(actor, "purchasing.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const where: Prisma.SupplierWhereInput = {
    storeId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
            { phone: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return { ok: true, total, items: rows.map(mapSupplier) };
}

export async function createSupplier(
  actor: PolicyUser,
  storeId: string,
  input: CreateSupplierBody,
): Promise<SupplierMutationResult> {
  if (!(await canInStore(actor, "purchasing.write", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true },
  });
  if (!store) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  try {
    const supplier = await prisma.supplier.create({
      data: {
        storeId,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        notes: input.notes ?? null,
        status: "active",
      },
    });
    return { ok: true, supplier: mapSupplier(supplier) };
  } catch {
    return { ok: false, status: 500, error: "Could not create supplier." };
  }
}

export async function updateSupplier(
  actor: PolicyUser,
  supplierId: string,
  input: UpdateSupplierBody,
): Promise<SupplierMutationResult> {
  const existing = await prisma.supplier.findUnique({
    where: { id: supplierId },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Supplier not found." };
  }

  const gate = await denyIfCannotAccessStore(
    actor,
    "purchasing.write",
    existing.storeId,
    "Supplier not found.",
  );
  if (!gate.ok) return gate;

  try {
    const supplier = await prisma.supplier.update({
      where: { id: supplierId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
    return { ok: true, supplier: mapSupplier(supplier) };
  } catch {
    return { ok: false, status: 500, error: "Could not update supplier." };
  }
}

export async function archiveSupplier(
  actor: PolicyUser,
  supplierId: string,
): Promise<SupplierMutationResult> {
  return updateSupplier(actor, supplierId, { status: "archived" });
}
