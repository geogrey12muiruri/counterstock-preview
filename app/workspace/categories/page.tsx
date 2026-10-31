import { CategoryTable } from "@/components/catalogue/CategoryTable";
import { canInStore } from "@/server/tenancy/store-access";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { listCategories } from "@/server/catalogue/category-service";

export default async function WorkspaceCategoriesPage() {
  const { user, store } = await requireWorkspaceContext();
  const canWrite = await canInStore(user, "catalog.write", store.id);
  const result = await listCategories(user, {
    storeId: store.id,
    includeArchived: true,
  });
  const categories = result.ok ? result.categories : [];

  return (
    <CategoryTable
      storeId={store.id}
      initialCategories={categories}
      canWrite={canWrite}
    />
  );
}
