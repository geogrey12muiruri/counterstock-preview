import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductHubView } from "@/components/catalogue/ProductHubView";
import { getProductHubDetail } from "@/server/catalogue/product-hub-query";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstString(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

export default async function WorkspaceProductHubPage({
  params,
  searchParams,
}: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const { id } = await params;
  const raw = await searchParams;

  const page = Number(firstString(raw.page) ?? "1");
  const pageSize = Number(firstString(raw.pageSize) ?? "10");

  const result = await getProductHubDetail(user, id, {
    storeId: store.id,
    movementsPage: Number.isFinite(page) ? page : 1,
    movementsPageSize: Number.isFinite(pageSize) ? pageSize : 25,
  });

  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="space-y-3">
        <p className="text-sm text-danger" role="alert">
          {result.error}
        </p>
        <Link
          href="/workspace/products"
          className="text-sm text-muted-foreground underline"
        >
          Back to products
        </Link>
      </div>
    );
  }

  return <ProductHubView hub={result.hub} />;
}
