import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { canInStore } from "@/server/tenancy/store-access";
import { denyIfCannotAccessStore } from "@/server/tenancy/operational-access";
import type {
  CreateWarehouseBody,
  UpdateWarehouseBody,
} from "@/lib/validations/warehouse";
import {
  assessWarehouseDeactivation,
  type WarehouseDeactivationBlocker,
  type WarehouseOpenWork,
} from "@/server/inventory/warehouse-deactivation";

export type WarehouseRow = {
  id: string;
  storeId: string;
  name: string;
  code: string | null;
  type: string;
  address: string | null;
  status: string;
};

export type WarehouseMutationErr = {
  ok: false;
  status: 403 | 404 | 400 | 409 | 500;
  error: string;
  code?: string;
  blockers?: WarehouseDeactivationBlocker[];
  details?: WarehouseOpenWork;
};

function toRow(existing: {
  id: string;
  storeId: string;
  name: string;
  code: string | null;
  type: string;
  address: string | null;
  status: string;
}): WarehouseRow {
  return {
    id: existing.id,
    storeId: existing.storeId,
    name: existing.name,
    code: existing.code,
    type: existing.type,
    address: existing.address,
    status: existing.status,
  };
}

async function assertMayDeactivate(
  warehouseId: string,
): Promise<null | WarehouseMutationErr> {
  const assessment = await assessWarehouseDeactivation(warehouseId);
  if (!assessment.blocked || !assessment.message) return null;
  return {
    ok: false,
    status: 409,
    code: "WAREHOUSE_HAS_OPEN_COMMITMENTS",
    error: assessment.message,
    blockers: assessment.blockers,
    details: assessment.work,
  };
}

export async function listWarehousesForStore(
  actor: PolicyUser,
  storeId: string,
): Promise<
  | { ok: true; warehouses: WarehouseRow[] }
  | { ok: false; status: 403; error: string }
> {
  if (!(await canInStore(actor, "stock.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const warehouses = await prisma.warehouse.findMany({
    where: { storeId },
    orderBy: [{ type: "asc" }, { name: "asc" }],
    select: {
      id: true,
      storeId: true,
      name: true,
      code: true,
      type: true,
      address: true,
      status: true,
    },
  });

  return { ok: true, warehouses };
}

export async function createWarehouse(
  actor: PolicyUser,
  storeId: string,
  input: CreateWarehouseBody,
): Promise<
  | { ok: true; warehouse: WarehouseRow }
  | { ok: false; status: 403 | 404 | 409 | 500; error: string }
> {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true, organizationId: true },
  });
  if (!store) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  const nameClash = await prisma.warehouse.findUnique({
    where: {
      storeId_name: { storeId, name: input.name },
    },
  });
  if (nameClash) {
    return {
      ok: false,
      status: 409,
      error: "A warehouse with this name already exists in this store.",
    };
  }

  try {
    const warehouse = await prisma.warehouse.create({
      data: {
        storeId,
        organizationId: store.organizationId,
        name: input.name,
        ...(input.code ? { code: input.code } : {}),
        type: input.type,
        ...(input.address ? { address: input.address } : {}),
      },
      select: {
        id: true,
        storeId: true,
        name: true,
        code: true,
        type: true,
        address: true,
        status: true,
      },
    });
    return { ok: true, warehouse };
  } catch {
    return { ok: false, status: 500, error: "Could not create warehouse." };
  }
}

export async function updateWarehouse(
  actor: PolicyUser,
  warehouseId: string,
  input: UpdateWarehouseBody,
): Promise<{ ok: true; warehouse: WarehouseRow } | WarehouseMutationErr> {
  const existing = await prisma.warehouse.findUnique({
    where: { id: warehouseId },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Warehouse not found." };
  }

  const gate = await denyIfCannotAccessStore(
    actor,
    "stock.write",
    existing.storeId,
    "Warehouse not found.",
  );
  if (!gate.ok) return gate;

  if (input.name && input.name !== existing.name) {
    const clash = await prisma.warehouse.findUnique({
      where: {
        storeId_name: { storeId: existing.storeId, name: input.name },
      },
    });
    if (clash) {
      return {
        ok: false,
        status: 409,
        error: "A warehouse with this name already exists in this store.",
      };
    }
  }

  if (input.status === "inactive" && existing.status === "active") {
    const activeCount = await prisma.warehouse.count({
      where: { storeId: existing.storeId, status: "active" },
    });
    if (activeCount <= 1) {
      return {
        ok: false,
        status: 400,
        code: "LAST_ACTIVE_WAREHOUSE",
        error: "A store must keep at least one active warehouse.",
      };
    }

    const blocked = await assertMayDeactivate(warehouseId);
    if (blocked) return blocked;
  }

  try {
    const warehouse = await prisma.warehouse.update({
      where: { id: warehouseId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: {
        id: true,
        storeId: true,
        name: true,
        code: true,
        type: true,
        address: true,
        status: true,
      },
    });
    return { ok: true, warehouse };
  } catch {
    return { ok: false, status: 500, error: "Could not update warehouse." };
  }
}

/**
 * Soft-deactivate a warehouse (Phase 3A: no normal hard delete once inventory exists).
 * Keeps at least one active warehouse per store.
 * G24: blocks while open commitments depend on this warehouse.
 */
export async function deleteWarehouse(
  actor: PolicyUser,
  warehouseId: string,
): Promise<{ ok: true; warehouse: WarehouseRow } | WarehouseMutationErr> {
  const existing = await prisma.warehouse.findUnique({
    where: { id: warehouseId },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Warehouse not found." };
  }

  const gate = await denyIfCannotAccessStore(
    actor,
    "stock.write",
    existing.storeId,
    "Warehouse not found.",
  );
  if (!gate.ok) return gate;

  if (existing.status === "inactive") {
    return { ok: true, warehouse: toRow(existing) };
  }

  const activeCount = await prisma.warehouse.count({
    where: { storeId: existing.storeId, status: "active" },
  });
  if (activeCount <= 1) {
    return {
      ok: false,
      status: 400,
      code: "LAST_ACTIVE_WAREHOUSE",
      error: "A store must keep at least one active warehouse.",
    };
  }

  const blocked = await assertMayDeactivate(warehouseId);
  if (blocked) return blocked;

  const warehouse = await prisma.warehouse.update({
    where: { id: warehouseId },
    data: { status: "inactive" },
    select: {
      id: true,
      storeId: true,
      name: true,
      code: true,
      type: true,
      address: true,
      status: true,
    },
  });

  return { ok: true, warehouse };
}
