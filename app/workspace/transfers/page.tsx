import { TransferWorkspace } from "@/components/transfers/TransferWorkspace";
import { canInStore } from "@/server/tenancy/store-access";
import { transferListQuerySchema } from "@/lib/validations/inventory";
import { listTransfers } from "@/server/inventory/transfer-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { prisma } from "@/server/db/client";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function WorkspaceTransfersPage({ searchParams }: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const raw = await searchParams;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") flat[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") flat[k] = v[0];
  }

  const parsed = transferListQuerySchema.safeParse(flat);
  const query = parsed.success
    ? parsed.data
    : { page: 1, pageSize: 25 as const };

  const [listResult, warehouses, skus] = await Promise.all([
    listTransfers(user, store.id, query),
    prisma.warehouse.findMany({
      where: { storeId: store.id, status: "active" },
      select: { id: true, name: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.sku.findMany({
      where: {
        product: {
          status: "active",
          type: "stocked",
          storeConfigs: {
            some: { storeId: store.id, enabled: true },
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

  const items = listResult.ok ? listResult.items : [];
  const total = listResult.ok ? listResult.total : 0;

  return (
    <TransferWorkspace
      storeId={store.id}
      initialItems={items}
      total={total}
      page={query.page}
      pageSize={query.pageSize}
      statusFilter={query.status}
      warehouses={warehouses}
      skus={skus.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.product.name,
      }))}
      canWrite={await canInStore(user, "stock.write", store.id)}
    />
  );
}
