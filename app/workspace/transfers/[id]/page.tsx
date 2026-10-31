import Link from "next/link";
import { notFound } from "next/navigation";
import { TransferDetailView } from "@/components/transfers/TransferDetailView";
import { canInStore } from "@/server/tenancy/store-access";
import { getTransferDetail } from "@/server/inventory/transfer-queries";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function WorkspaceTransferDetailPage({ params }: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const { id } = await params;
  const result = await getTransferDetail(user, store.id, id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-400">{result.error}</p>
        <Link href="/workspace/transfers" className="text-sm text-muted-foreground underline">
          Back to transfers
        </Link>
      </div>
    );
  }

  return (
    <TransferDetailView
      transfer={result.transfer}
      canWrite={await canInStore(user, "stock.write", store.id)}
    />
  );
}
