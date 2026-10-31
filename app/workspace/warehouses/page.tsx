import { WarehouseTable } from "@/components/warehouses/WarehouseTable";
import { canInStore } from "@/server/tenancy/store-access";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { prisma } from "@/server/db/client";

export default async function WorkspaceWarehousesPage() {
  const { user, store } = await requireWorkspaceContext();
  const canWriteStock = await canInStore(user, "stock.write", store.id);

  const warehouses = await prisma.warehouse.findMany({
    where: { storeId: store.id },
    select: {
      id: true,
      name: true,
      code: true,
      type: true,
      address: true,
      status: true,
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });

  return (
    <WarehouseTable
      storeId={store.id}
      initialWarehouses={warehouses}
      canWrite={canWriteStock}
    />
  );
}
