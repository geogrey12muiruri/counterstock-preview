import { PurchasingWorkspace } from "@/components/purchasing/PurchasingWorkspace";
import { canInStore } from "@/server/tenancy/store-access";
import { purchaseOrderListQuerySchema } from "@/lib/validations/purchasing";
import { listPurchaseOrders } from "@/server/purchasing/purchase-order-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { prisma } from "@/server/db/client";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function WorkspacePurchasingPage({
  searchParams,
}: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const raw = await searchParams;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") flat[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") flat[k] = v[0];
  }

  const parsed = purchaseOrderListQuerySchema.safeParse(flat);
  const query = parsed.success
    ? parsed.data
    : { page: 1, pageSize: 25 as const };

  const [listResult, warehouses, suppliers, skus] = await Promise.all([
    listPurchaseOrders(user, store.id, query),
    prisma.warehouse.findMany({
      where: { storeId: store.id, status: "active" },
      select: { id: true, name: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.supplier.findMany({
      where: { storeId: store.id, status: "active" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.sku.findMany({
      where: {
        product: {
          status: "active",
          isPurchasable: true,
          storeConfigs: {
            some: {
              storeId: store.id,
              enabled: true,
              purchasingEnabled: true,
            },
          },
        },
      },
      select: {
        id: true,
        code: true,
        product: { select: { name: true } },
      },
      orderBy: { code: "asc" },
      take: 2000,
    }),
  ]);

  return (
    <PurchasingWorkspace
      initialItems={listResult.ok ? listResult.items : []}
      total={listResult.ok ? listResult.total : 0}
      page={query.page}
      pageSize={query.pageSize}
      statusFilter={query.status}
      warehouses={warehouses}
      suppliers={suppliers}
      skus={skus.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.product.name,
      }))}
      canWrite={await canInStore(user, "purchasing.write", store.id)}
    />
  );
}
