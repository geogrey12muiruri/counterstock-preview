import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type {
  CreateCustomerBody,
  CustomerListQuery,
  UpdateCustomerBody,
} from "@/lib/validations/customer";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import { denyIfCannotAccessStore } from "@/server/tenancy/operational-access";

export type CustomerRow = {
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

function mapCustomer(row: {
  id: string;
  storeId: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): CustomerRow {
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

export type CustomerListResult =
  | { ok: true; items: CustomerRow[]; total: number }
  | { ok: false; status: number; error: string };

export type CustomerMutationResult =
  | { ok: true; customer: CustomerRow }
  | { ok: false; status: number; error: string };

export async function listCustomers(
  actor: PolicyUser,
  storeId: string,
  query: CustomerListQuery,
): Promise<CustomerListResult> {
  if (!(await canInStore(actor, "orders.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const where: Prisma.CustomerWhereInput = {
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
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return { ok: true, total, items: rows.map(mapCustomer) };
}

export async function createCustomer(
  actor: PolicyUser,
  storeId: string,
  input: CreateCustomerBody,
): Promise<CustomerMutationResult> {
  if (!(await canInStore(actor, "orders.write", storeId))) {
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
    const customer = await prisma.customer.create({
      data: {
        storeId,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        notes: input.notes ?? null,
        status: "active",
      },
    });
    return { ok: true, customer: mapCustomer(customer) };
  } catch {
    return { ok: false, status: 500, error: "Could not create customer." };
  }
}

export async function updateCustomer(
  actor: PolicyUser,
  customerId: string,
  input: UpdateCustomerBody,
): Promise<CustomerMutationResult> {
  const existing = await prisma.customer.findUnique({
    where: { id: customerId },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Customer not found." };
  }

  const gate = await denyIfCannotAccessStore(
    actor,
    "orders.write",
    existing.storeId,
    "Customer not found.",
  );
  if (!gate.ok) return gate;

  try {
    const customer = await prisma.customer.update({
      where: { id: customerId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
    return { ok: true, customer: mapCustomer(customer) };
  } catch {
    return { ok: false, status: 500, error: "Could not update customer." };
  }
}

export async function archiveCustomer(
  actor: PolicyUser,
  customerId: string,
): Promise<CustomerMutationResult> {
  return updateCustomer(actor, customerId, { status: "archived" });
}
