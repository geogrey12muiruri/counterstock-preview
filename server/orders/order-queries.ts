import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type { OrderListQuery } from "@/lib/validations/order";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";

function dec(n: Prisma.Decimal | number | null | undefined): number {
  if (n == null) return 0;
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

export type OrderListItem = {
  id: string;
  status: string;
  channel: string;
  warehouseId: string;
  warehouseName: string;
  customerId: string | null;
  customerName: string | null;
  lineCount: number;
  subtotal: number;
  /** Charged total after discount (same basis as POS till / receipt). */
  grandTotal: number;
  discountAmount: number;
  notes: string | null;
  receiptNumber: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  amountTendered: number | null;
  changeDue: number | null;
  createdAt: string;
  confirmedAt: string | null;
  fulfilledAt: string | null;
  cancelledAt: string | null;
};

export type OrderDetail = OrderListItem & {
  storeName: string;
  cancelReason: string | null;
  createdById: string;
  createdByName: string;
  confirmedByName: string | null;
  fulfilledByName: string | null;
  cancelledByName: string | null;
  lines: Array<{
    id: string;
    skuId: string;
    skuCode: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
};

export type OrderListResult =
  | { ok: true; items: OrderListItem[]; total: number }
  | { ok: false; status: number; error: string };

export type OrderDetailResult =
  | { ok: true; order: OrderDetail }
  | { ok: false; status: number; error: string };

function lineSubtotal(
  lines: Array<{ quantity: Prisma.Decimal; unitPrice: Prisma.Decimal }>,
): number {
  return lines.reduce(
    (sum, line) => sum + dec(line.quantity) * dec(line.unitPrice),
    0,
  );
}

function roundMoney(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Final charged amount — matches POS checkout (subtotal − discount). */
function grandTotalFrom(subtotal: number, discountAmount: number): number {
  return roundMoney(Math.max(0, subtotal - discountAmount));
}

export async function listOrders(
  actor: PolicyUser,
  storeId: string,
  query: OrderListQuery,
): Promise<OrderListResult> {
  if (!(await canInStore(actor, "orders.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const where: Prisma.SalesOrderWhereInput = {
    storeId,
    ...(query.status ? { status: query.status } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.salesOrder.count({ where }),
    prisma.salesOrder.findMany({
      where,
      include: {
        warehouse: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        lines: { select: { quantity: true, unitPrice: true } },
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
    items: rows.map((r) => {
      const subtotal = lineSubtotal(r.lines);
      const discountAmount = dec(r.discountAmount);
      return {
        id: r.id,
        status: r.status,
        channel: r.channel,
        warehouseId: r.warehouseId,
        warehouseName: r.warehouse.name,
        customerId: r.customerId,
        customerName: r.customer?.name ?? null,
        lineCount: r._count.lines,
        subtotal,
        grandTotal: grandTotalFrom(subtotal, discountAmount),
        discountAmount,
        notes: r.notes,
        receiptNumber: r.receiptNumber,
        paymentMethod: r.paymentMethod,
        paymentReference: r.paymentReference,
        amountTendered:
          r.amountTendered == null ? null : dec(r.amountTendered),
        changeDue: r.changeDue == null ? null : dec(r.changeDue),
        createdAt: r.createdAt.toISOString(),
        confirmedAt: r.confirmedAt?.toISOString() ?? null,
        fulfilledAt: r.fulfilledAt?.toISOString() ?? null,
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
      };
    }),
  };
}

export async function getOrderDetail(
  actor: PolicyUser,
  storeId: string,
  orderId: string,
): Promise<OrderDetailResult> {
  if (!(await canInStore(actor, "orders.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const row = await prisma.salesOrder.findFirst({
    where: { id: orderId, storeId },
    include: {
      store: { select: { name: true } },
      warehouse: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      confirmedBy: { select: { name: true } },
      fulfilledBy: { select: { name: true } },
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
    return { ok: false, status: 404, error: "Order not found." };
  }

  const lines = row.lines.map((line) => {
    const quantity = dec(line.quantity);
    const unitPrice = dec(line.unitPrice);
    return {
      id: line.id,
      skuId: line.skuId,
      skuCode: line.sku.code,
      productName: line.sku.product.name,
      quantity,
      unitPrice,
      lineTotal: quantity * unitPrice,
    };
  });

  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const discountAmount = dec(row.discountAmount);
  return {
    ok: true,
    order: {
      id: row.id,
      status: row.status,
      channel: row.channel,
      storeName: row.store.name,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      customerId: row.customerId,
      customerName: row.customer?.name ?? null,
      lineCount: lines.length,
      subtotal,
      grandTotal: grandTotalFrom(subtotal, discountAmount),
      discountAmount,
      notes: row.notes,
      receiptNumber: row.receiptNumber,
      paymentMethod: row.paymentMethod,
      paymentReference: row.paymentReference,
      amountTendered:
        row.amountTendered == null ? null : dec(row.amountTendered),
      changeDue: row.changeDue == null ? null : dec(row.changeDue),
      createdAt: row.createdAt.toISOString(),
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      fulfilledAt: row.fulfilledAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelReason: row.cancelReason,
      createdById: row.createdById,
      createdByName: row.createdBy.name ?? "User",
      confirmedByName: row.confirmedBy?.name ?? null,
      fulfilledByName: row.fulfilledBy?.name ?? null,
      cancelledByName: row.cancelledBy?.name ?? null,
      lines,
    },
  };
}

/** Open (DRAFT / CONFIRMED) sales orders in the organization with a line for any of the SKUs. */
export async function countOpenSalesOrdersForSkus(
  db: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<{ draft: number; confirmed: number }> {
  const counts = { draft: 0, confirmed: 0 };
  if (skuIds.length === 0) return counts;
  const rows = await db.salesOrder.groupBy({
    by: ["status"],
    where: {
      status: { in: ["DRAFT", "CONFIRMED"] },
      store: { organizationId },
      lines: { some: { skuId: { in: skuIds } } },
    },
    _count: { _all: true },
  });
  for (const r of rows) {
    if (r.status === "DRAFT") counts.draft = r._count._all;
    if (r.status === "CONFIRMED") counts.confirmed = r._count._all;
  }
  return counts;
}

/** SKU ids that appear on any sales order line, in any order status. */
export async function skuIdsReferencedBySalesOrders(
  db: Prisma.TransactionClient,
  skuIds: string[],
): Promise<Set<string>> {
  if (skuIds.length === 0) return new Set();
  const rows = await db.salesOrderLine.findMany({
    where: { skuId: { in: skuIds } },
    select: { skuId: true },
    distinct: ["skuId"],
  });
  return new Set(rows.map((r) => r.skuId));
}
