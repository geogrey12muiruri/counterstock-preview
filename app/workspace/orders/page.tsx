import { OrderWorkspace } from "@/components/orders/OrderWorkspace";
import { canInStore } from "@/server/tenancy/store-access";
import { orderListQuerySchema } from "@/lib/validations/order";
import { listOrders } from "@/server/orders/order-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { prisma } from "@/server/db/client";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function WorkspaceOrdersPage({ searchParams }: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const raw = await searchParams;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") flat[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") flat[k] = v[0];
  }

  const parsed = orderListQuerySchema.safeParse(flat);
  const query = parsed.success
    ? parsed.data
    : { page: 1, pageSize: 25 as const };

  const [listResult, warehouses, customers, skus, balances] = await Promise.all([
    listOrders(user, store.id, query),
    prisma.warehouse.findMany({
      where: { storeId: store.id, status: "active" },
      select: { id: true, name: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.customer.findMany({
      where: { storeId: store.id, status: "active" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.sku.findMany({
      where: {
        product: {
          status: "active",
          isSellable: true,
          storeConfigs: {
            some: { storeId: store.id, enabled: true, salesEnabled: true },
          },
        },
      },
      select: {
        id: true,
        code: true,
        product: { select: { name: true, type: true } },
      },
      orderBy: { code: "asc" },
      take: 2000,
    }),
    prisma.inventoryBalance.findMany({
      where: {
        warehouse: { storeId: store.id, status: "active" },
      },
      select: {
        warehouseId: true,
        skuId: true,
        quantityOnHand: true,
        quantityReserved: true,
      },
    }),
  ]);

  const stockByWarehouse: Record<string, Record<string, number>> = {};
  for (const row of balances) {
    const onHand = Number(row.quantityOnHand);
    const reserved = Number(row.quantityReserved);
    const available = onHand - reserved;
    if (available <= 0) continue;
    const bySku = (stockByWarehouse[row.warehouseId] ??= {});
    bySku[row.skuId] = available;
  }

  const items = listResult.ok ? listResult.items : [];
  const total = listResult.ok ? listResult.total : 0;

  return (
    <OrderWorkspace
      storeId={store.id}
      initialItems={items}
      total={total}
      page={query.page}
      pageSize={query.pageSize}
      statusFilter={query.status}
      warehouses={warehouses}
      customers={customers}
      skus={skus.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.product.name,
        stocked: s.product.type === "stocked",
      }))}
      stockByWarehouse={stockByWarehouse}
      canWrite={await canInStore(user, "orders.write", store.id)}
    />
  );
}
