import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type { TransferListQuery } from "@/lib/validations/inventory";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";

function dec(n: Prisma.Decimal | number | null | undefined): number | null {
  if (n == null) return null;
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

export type TransferListItem = {
  id: string;
  status: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  lineCount: number;
  notes: string | null;
  createdAt: string;
  shippedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
};

export type TransferDetail = TransferListItem & {
  cancelReason: string | null;
  createdById: string;
  createdByName: string;
  shippedByName: string | null;
  receivedByName: string | null;
  cancelledByName: string | null;
  lines: Array<{
    id: string;
    skuId: string;
    skuCode: string;
    productName: string;
    quantityRequested: number;
    quantityShipped: number | null;
  }>;
};

export type TransferListResult =
  | { ok: true; items: TransferListItem[]; total: number }
  | { ok: false; status: number; error: string };

export type TransferDetailResult =
  | { ok: true; transfer: TransferDetail }
  | { ok: false; status: number; error: string };

export async function listTransfers(
  actor: PolicyUser,
  storeId: string,
  query: TransferListQuery,
): Promise<TransferListResult> {
  if (!(await canInStore(actor, "stock.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const where: Prisma.StockTransferWhereInput = {
    fromWarehouse: { storeId },
    toWarehouse: { storeId },
    ...(query.status ? { status: query.status } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.stockTransfer.count({ where }),
    prisma.stockTransfer.findMany({
      where,
      include: {
        fromWarehouse: { select: { id: true, name: true } },
        toWarehouse: { select: { id: true, name: true } },
        _count: { select: { lines: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    ok: true,
    total,
    items: rows.map((r) => ({
      id: r.id,
      status: r.status,
      fromWarehouseId: r.fromWarehouseId,
      fromWarehouseName: r.fromWarehouse.name,
      toWarehouseId: r.toWarehouseId,
      toWarehouseName: r.toWarehouse.name,
      lineCount: r._count.lines,
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
      shippedAt: r.shippedAt?.toISOString() ?? null,
      receivedAt: r.receivedAt?.toISOString() ?? null,
      cancelledAt: r.cancelledAt?.toISOString() ?? null,
    })),
  };
}

export async function getTransferDetail(
  actor: PolicyUser,
  storeId: string,
  transferId: string,
): Promise<TransferDetailResult> {
  if (!(await canInStore(actor, "stock.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const row = await prisma.stockTransfer.findFirst({
    where: {
      id: transferId,
      fromWarehouse: { storeId },
      toWarehouse: { storeId },
    },
    include: {
      fromWarehouse: { select: { id: true, name: true } },
      toWarehouse: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      shippedBy: { select: { name: true } },
      receivedBy: { select: { name: true } },
      cancelledBy: { select: { name: true } },
      lines: {
        include: {
          sku: {
            select: {
              id: true,
              code: true,
              product: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!row) {
    return { ok: false, status: 404, error: "Transfer not found." };
  }

  return {
    ok: true,
    transfer: {
      id: row.id,
      status: row.status,
      fromWarehouseId: row.fromWarehouseId,
      fromWarehouseName: row.fromWarehouse.name,
      toWarehouseId: row.toWarehouseId,
      toWarehouseName: row.toWarehouse.name,
      lineCount: row.lines.length,
      notes: row.notes,
      cancelReason: row.cancelReason,
      createdById: row.createdById,
      createdByName: row.createdBy.name,
      shippedByName: row.shippedBy?.name ?? null,
      receivedByName: row.receivedBy?.name ?? null,
      cancelledByName: row.cancelledBy?.name ?? null,
      createdAt: row.createdAt.toISOString(),
      shippedAt: row.shippedAt?.toISOString() ?? null,
      receivedAt: row.receivedAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      lines: row.lines.map((l) => ({
        id: l.id,
        skuId: l.skuId,
        skuCode: l.sku.code,
        productName: l.sku.product.name,
        quantityRequested: dec(l.quantityRequested) ?? 0,
        quantityShipped: dec(l.quantityShipped),
      })),
    },
  };
}

/** Open (DRAFT / IN_TRANSIT) transfers in the organization with a line for any of the SKUs. */
export async function countOpenTransfersForSkus(
  db: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<{ draft: number; inTransit: number }> {
  const counts = { draft: 0, inTransit: 0 };
  if (skuIds.length === 0) return counts;
  const rows = await db.stockTransfer.groupBy({
    by: ["status"],
    where: {
      status: { in: ["DRAFT", "IN_TRANSIT"] },
      fromWarehouse: { store: { organizationId } },
      lines: { some: { skuId: { in: skuIds } } },
    },
    _count: { _all: true },
  });
  for (const r of rows) {
    if (r.status === "DRAFT") counts.draft = r._count._all;
    if (r.status === "IN_TRANSIT") counts.inTransit = r._count._all;
  }
  return counts;
}

/** SKU ids that appear on any stock transfer line, in any transfer status. */
export async function skuIdsReferencedByTransfers(
  db: Prisma.TransactionClient,
  skuIds: string[],
): Promise<Set<string>> {
  if (skuIds.length === 0) return new Set();
  const rows = await db.stockTransferLine.findMany({
    where: { skuId: { in: skuIds } },
    select: { skuId: true },
    distinct: ["skuId"],
  });
  return new Set(rows.map((r) => r.skuId));
}
