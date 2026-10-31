import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderDetailView } from "@/components/orders/OrderDetailView";
import { canInStore } from "@/server/tenancy/store-access";
import { getOrderDetail } from "@/server/orders/order-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function WorkspaceOrderDetailPage({ params }: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const { id } = await params;
  const result = await getOrderDetail(user, store.id, id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-400">{result.error}</p>
        <Link
          href="/workspace/orders"
          className="text-sm text-muted-foreground underline"
        >
          Back to orders
        </Link>
      </div>
    );
  }

  return (
    <OrderDetailView
      order={result.order}
      canWriteOrders={await canInStore(user, "orders.write", store.id)}
      canWriteStock={await canInStore(user, "stock.write", store.id)}
    />
  );
}
