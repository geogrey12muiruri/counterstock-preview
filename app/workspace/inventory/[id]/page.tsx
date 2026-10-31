import { notFound } from "next/navigation";
import { InventoryDetailView } from "@/components/inventory/InventoryDetailView";
import {
  getInventoryBalanceById,
  listMovementsForBalance,
} from "@/server/inventory/inventory-balance-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; pageSize?: string }>;
};

export default async function WorkspaceInventoryDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { user } = await requireWorkspaceContext();
  const { id } = await params;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(1, Number(sp.pageSize ?? "25") || 25));

  const balanceResult = await getInventoryBalanceById(user, id);
  if (!balanceResult.ok) notFound();

  const movementsResult = await listMovementsForBalance(user, id, {
    page,
    pageSize,
  });
  if (!movementsResult.ok) notFound();

  return (
    <InventoryDetailView
      balance={balanceResult.balance}
      movements={movementsResult.items}
      total={movementsResult.total}
      page={page}
      pageSize={pageSize}
    />
  );
}
