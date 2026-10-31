import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type { PurchaseOrderListQuery } from "@/lib/validations/purchasing";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";

function dec(n: Prisma.Decimal | number): number {
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

export type PurchaseOrderListItem = {
  id: string;
  status: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  lineCount: number;
  orderedTotal: number;
  createdAt: string;
  createdByName: string;
};

export type PurchaseOrderDetail = {
  id: string;
  storeId: string;
  status: string;
  notes: string | null;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  createdById: string;
  createdByName: string;
  orderedAt: string | null;
  orderedByName: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  orderedTotal: number;
  lines: Array<{
    id: string;
    skuId: string;
    skuCode: string;
    productName: string;
    quantityOrdered: number;
    quantityReceived: number;
    quantityRemaining: number;
    unitCost: number;
    lineTotal: number;
  }>;
  receipts: Array<{
    id: string;
    receivedAt: string;
    receivedByName: string;
    notes: string | null;
    lines: Array<{
      id: string;
      purchaseOrderLineId: string;
      skuCode: string;
      quantityReceived: number;
    }>;
  }>;
};

export type PoListResult =
  | { ok: true; items: PurchaseOrderListItem[]; total: number }
  | { ok: false; status: number; error: string };

export type PoDetailResult =
  | { ok: true; order: PurchaseOrderDetail }
  | { ok: false; status: number; error: string };

export async function listPurchaseOrders(
  actor: PolicyUser,
  storeId: string,
  query: PurchaseOrderListQuery,
): Promise<PoListResult> {
  if (!(await canInStore(actor, "purchasing.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const where: Prisma.PurchaseOrderWhereInput = {
    storeId,
    ...(query.status ? { status: query.status } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.findMany({
      where,
      include: {
        supplier: { select: { id: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        createdBy: { select: { name: true } },
        lines: { select: { quantityOrdered: true, unitCost: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    ok: true,
    total,
    items: rows.map((row) => ({
      id: row.id,
      status: row.status,
      supplierId: row.supplierId,
      supplierName: row.supplier.name,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      lineCount: row.lines.length,
      orderedTotal: row.lines.reduce(
        (sum, l) => sum + dec(l.quantityOrdered) * dec(l.unitCost),
        0,
      ),
      createdAt: row.createdAt.toISOString(),
      createdByName: row.createdBy.name ?? "User",
    })),
  };
}

export async function getPurchaseOrderDetail(
  actor: PolicyUser,
  purchaseOrderId: string,
): Promise<PoDetailResult> {
  const row = await prisma.purchaseOrder.findUnique({
    where: { id: purchaseOrderId },
    select: { storeId: true },
  });
  if (!row) {
    return { ok: false, status: 404, error: "Purchase order not found." };
  }
  if (!(await canInStore(actor, "purchasing.read", row.storeId))) {
    return { ok: false, status: 404, error: "Purchase order not found." };
  }

  const full = await prisma.purchaseOrder.findFirst({
    where: { id: purchaseOrderId, storeId: row.storeId },
    include: {
      supplier: { select: { id: true, name: true } },
      warehouse: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      orderedBy: { select: { name: true } },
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
          receiptLines: { select: { quantityReceived: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      receipts: {
        include: {
          receivedBy: { select: { name: true } },
          lines: {
            include: {
              purchaseOrderLine: {
                include: { sku: { select: { code: true } } },
              },
            },
          },
        },
        orderBy: { receivedAt: "desc" },
      },
    },
  });

  if (!full) {
    return { ok: false, status: 404, error: "Purchase order not found." };
  }

  const lines = full.lines.map((line) => {
    const quantityOrdered = dec(line.quantityOrdered);
    const quantityReceived = line.receiptLines.reduce(
      (sum, rl) => sum + dec(rl.quantityReceived),
      0,
    );
    const unitCost = dec(line.unitCost);
    return {
      id: line.id,
      skuId: line.skuId,
      skuCode: line.sku.code,
      productName: line.sku.product.name,
      quantityOrdered,
      quantityReceived,
      quantityRemaining: quantityOrdered - quantityReceived,
      unitCost,
      lineTotal: quantityOrdered * unitCost,
    };
  });

  return {
    ok: true,
    order: {
      id: full.id,
      storeId: full.storeId,
      status: full.status,
      notes: full.notes,
      supplierId: full.supplierId,
      supplierName: full.supplier.name,
      warehouseId: full.warehouseId,
      warehouseName: full.warehouse.name,
      createdById: full.createdById,
      createdByName: full.createdBy.name ?? "User",
      orderedAt: full.orderedAt?.toISOString() ?? null,
      orderedByName: full.orderedBy?.name ?? null,
      cancelledAt: full.cancelledAt?.toISOString() ?? null,
      cancelledByName: full.cancelledBy?.name ?? null,
      cancelReason: full.cancelReason,
      createdAt: full.createdAt.toISOString(),
      updatedAt: full.updatedAt.toISOString(),
      orderedTotal: lines.reduce((sum, l) => sum + l.lineTotal, 0),
      lines,
      receipts: full.receipts.map((r) => ({
        id: r.id,
        receivedAt: r.receivedAt.toISOString(),
        receivedByName: r.receivedBy.name ?? "User",
        notes: r.notes,
        lines: r.lines.map((rl) => ({
          id: rl.id,
          purchaseOrderLineId: rl.purchaseOrderLineId,
          skuCode: rl.purchaseOrderLine.sku.code,
          quantityReceived: dec(rl.quantityReceived),
        })),
      })),
    },
  };
}

/** Open (DRAFT / ORDERED / PARTIALLY_RECEIVED) purchase orders in the organization with a line for any of the SKUs. */
export async function countOpenPurchaseOrdersForSkus(
  db: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<{ draft: number; ordered: number; partiallyReceived: number }> {
  const counts = { draft: 0, ordered: 0, partiallyReceived: 0 };
  if (skuIds.length === 0) return counts;
  const rows = await db.purchaseOrder.groupBy({
    by: ["status"],
    where: {
      status: { in: ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] },
      store: { organizationId },
      lines: { some: { skuId: { in: skuIds } } },
    },
    _count: { _all: true },
  });
  for (const r of rows) {
    if (r.status === "DRAFT") counts.draft = r._count._all;
    if (r.status === "ORDERED") counts.ordered = r._count._all;
    if (r.status === "PARTIALLY_RECEIVED") counts.partiallyReceived = r._count._all;
  }
  return counts;
}

/** SKU ids that appear on any purchase order line, in any PO status. */
export async function skuIdsReferencedByPurchaseOrders(
  db: Prisma.TransactionClient,
  skuIds: string[],
): Promise<Set<string>> {
  if (skuIds.length === 0) return new Set();
  const rows = await db.purchaseOrderLine.findMany({
    where: { skuId: { in: skuIds } },
    select: { skuId: true },
    distinct: ["skuId"],
  });
  return new Set(rows.map((r) => r.skuId));
}
