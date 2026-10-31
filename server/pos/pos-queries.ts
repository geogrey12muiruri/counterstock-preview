import { Prisma } from "@prisma/client";
import type { PolicyUser } from "@/lib/rbac";
import type { PosSalesListQuery } from "@/lib/validations/pos";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";

function dec(n: Prisma.Decimal | number | null | undefined): number {
  if (n == null) return 0;
  if (typeof n === "number") return n;
  return new Prisma.Decimal(n).toNumber();
}

function roundMoney(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export type PosSaleListItem = {
  id: string;
  receiptNumber: string;
  customerId: string | null;
  customerName: string | null;
  paymentMethod: string;
  paymentReference: string | null;
  discountAmount: number;
  amountTendered: number;
  changeDue: number;
  subtotal: number;
  grandTotal: number;
  lineCount: number;
  fulfilledAt: string;
  createdByName: string;
};

export type PosSaleDetail = PosSaleListItem & {
  warehouseId: string;
  warehouseName: string;
  notes: string | null;
  lines: Array<{
    skuId: string;
    skuCode: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    unitLabel: string | null;
  }>;
};

async function canAccessPosHistory(
  actor: PolicyUser,
  storeId: string,
): Promise<boolean> {
  return (
    (await canInStore(actor, "pos.checkout", storeId)) ||
    (await canInStore(actor, "orders.read", storeId))
  );
}

export async function listPosSales(
  actor: PolicyUser,
  storeId: string,
  query: PosSalesListQuery,
): Promise<
  | { ok: true; items: PosSaleListItem[]; total: number }
  | { ok: false; status: number; error: string }
> {
  if (!(await canAccessPosHistory(actor, storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const where: Prisma.SalesOrderWhereInput = {
    storeId,
    channel: "POS",
    ...(query.q
      ? {
          OR: [
            { receiptNumber: { contains: query.q, mode: "insensitive" } },
            { customer: { name: { contains: query.q, mode: "insensitive" } } },
            { paymentReference: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.salesOrder.count({ where }),
    prisma.salesOrder.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true } },
        createdBy: { select: { name: true } },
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
      const subtotal = roundMoney(
        r.lines.reduce(
          (s, l) => s + dec(l.quantity) * dec(l.unitPrice),
          0,
        ),
      );
      const discountAmount = roundMoney(dec(r.discountAmount));
      return {
        id: r.id,
        receiptNumber: r.receiptNumber ?? "",
        customerId: r.customerId,
        customerName: r.customer?.name ?? null,
        paymentMethod: r.paymentMethod ?? "",
        paymentReference: r.paymentReference,
        discountAmount,
        amountTendered: roundMoney(dec(r.amountTendered)),
        changeDue: roundMoney(dec(r.changeDue)),
        subtotal,
        grandTotal: roundMoney(subtotal - discountAmount),
        lineCount: r._count.lines,
        fulfilledAt: (r.fulfilledAt ?? r.createdAt).toISOString(),
        createdByName: r.createdBy.name ?? "User",
      };
    }),
  };
}

export async function getPosSaleByReceipt(
  actor: PolicyUser,
  storeId: string,
  receiptNumber: string,
): Promise<
  | { ok: true; sale: PosSaleDetail }
  | { ok: false; status: number; error: string }
> {
  if (!(await canAccessPosHistory(actor, storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const trimmed = receiptNumber.trim();
  if (!trimmed) {
    return { ok: false, status: 404, error: "Receipt not found." };
  }

  const row = await prisma.salesOrder.findFirst({
    where: {
      storeId,
      channel: "POS",
      receiptNumber: trimmed,
    },
    include: {
      warehouse: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      lines: {
        include: {
          sku: {
            select: {
              id: true,
              code: true,
              product: { select: { name: true, unitLabel: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!row || !row.receiptNumber) {
    return { ok: false, status: 404, error: "Receipt not found." };
  }

  const lines = row.lines.map((line) => {
    const quantity = dec(line.quantity);
    const unitPrice = dec(line.unitPrice);
    return {
      skuId: line.skuId,
      skuCode: line.sku.code,
      productName: line.sku.product.name,
      quantity,
      unitPrice,
      lineTotal: roundMoney(quantity * unitPrice),
      unitLabel: line.sku.product.unitLabel,
    };
  });
  const subtotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  const discountAmount = roundMoney(dec(row.discountAmount));

  return {
    ok: true,
    sale: {
      id: row.id,
      receiptNumber: row.receiptNumber,
      customerId: row.customerId,
      customerName: row.customer?.name ?? null,
      paymentMethod: row.paymentMethod ?? "",
      paymentReference: row.paymentReference,
      discountAmount,
      amountTendered: roundMoney(dec(row.amountTendered)),
      changeDue: roundMoney(dec(row.changeDue)),
      subtotal,
      grandTotal: roundMoney(subtotal - discountAmount),
      lineCount: lines.length,
      fulfilledAt: (row.fulfilledAt ?? row.createdAt).toISOString(),
      createdByName: row.createdBy.name ?? "User",
      warehouseId: row.warehouse.id,
      warehouseName: row.warehouse.name,
      notes: row.notes,
      lines,
    },
  };
}

export async function getPosSaleById(
  actor: PolicyUser,
  storeId: string,
  orderId: string,
): Promise<
  | { ok: true; sale: PosSaleDetail }
  | { ok: false; status: number; error: string }
> {
  if (!(await canAccessPosHistory(actor, storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const row = await prisma.salesOrder.findFirst({
    where: { id: orderId, storeId, channel: "POS" },
    select: { receiptNumber: true },
  });
  if (!row?.receiptNumber) {
    return { ok: false, status: 404, error: "Sale not found." };
  }
  return getPosSaleByReceipt(actor, storeId, row.receiptNumber);
}
