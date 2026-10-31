import { ProductTable } from "@/components/catalogue/ProductTable";
import { canInStore } from "@/server/tenancy/store-access";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { listCategories } from "@/server/catalogue/category-service";
import { listProducts } from "@/server/catalogue/product-service";

type PageProps = {
  searchParams: Promise<{ showAll?: string }>;
};

export default async function WorkspaceProductsPage({ searchParams }: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const params = await searchParams;
  const showAll = params.showAll === "1";
  const canWrite = await canInStore(user, "catalog.write", store.id);

  const [productsResult, categoriesResult] = await Promise.all([
    listProducts(user, { storeId: store.id, showAll }),
    listCategories(user, { storeId: store.id, includeArchived: false }),
  ]);

  const products = productsResult.ok ? productsResult.products : [];
  const categories = categoriesResult.ok
    ? categoriesResult.categories.map((c) => ({ id: c.id, name: c.name }))
    : [];

  return (
    <ProductTable
      storeId={store.id}
      storeName={store.name}
      initialProducts={products}
      categories={categories}
      canWrite={canWrite}
      showAll={showAll}
    />
  );
}
