import Link from "next/link";
import { notFound } from "next/navigation";
import { PurchaseOrderDetailView } from "@/components/purchasing/PurchaseOrderDetailView";
import { canInStore } from "@/server/tenancy/store-access";
import { getPurchaseOrderDetail } from "@/server/purchasing/purchase-order-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function WorkspacePurchaseOrderDetailPage({
  params,
}: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const { id } = await params;

  const result = await getPurchaseOrderDetail(user, id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-400">{result.error}</p>
        <Link
          href="/workspace/purchasing"
          className="text-sm text-muted-foreground underline"
        >
          Back to purchasing
        </Link>
      </div>
    );
  }

  if (result.order.storeId !== store.id) {
    notFound();
  }

  return (
    <PurchaseOrderDetailView
      order={result.order}
      canWritePurchasing={await canInStore(user, "purchasing.write", store.id)}
      canWriteStock={await canInStore(user, "stock.write", store.id)}
    />
  );
}
