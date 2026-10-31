import { TillWorkspace } from "@/components/pos/TillWorkspace";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

export default async function WorkspaceTillPage() {
  const { user, store } = await requireWorkspaceContext();

  const [warehouses, customers] = await Promise.all([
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
  ]);

  return (
    <TillWorkspace
      storeId={store.id}
      storeName={store.name}
      warehouses={warehouses}
      customers={customers}
      canCheckout={await canInStore(user, "pos.checkout", store.id)}
    />
  );
}
