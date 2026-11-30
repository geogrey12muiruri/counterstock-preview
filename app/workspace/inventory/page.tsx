import { InventoryTable } from "@/components/inventory/InventoryTable";
import { canInStore } from "@/server/tenancy/store-access";
import { inventoryListQuerySchema } from "@/lib/validations/inventory";
import {
  listInventoryBalances,
  listInventoryProductSummaries,
} from "@/server/inventory/inventory-balance-queries";
import { listCategories } from "@/server/catalogue/category-service";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { prisma } from "@/server/db/client";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function WorkspaceInventoryPage({
  searchParams,
}: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const raw = await searchParams;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") flat[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") flat[k] = v[0];
  }

  const parsed = inventoryListQuerySchema.safeParse(flat);
  const query = parsed.success
    ? parsed.data
    : {
        page: 1,
        pageSize: 10 as const,
        includeZero: false,
        lowStock: false,
        belowReorder: false,
        noOpening: false,
        noPrice: false,
        view: "products" as const,
      };

  const view = query.view ?? "products";

  /**
   * Locations default: hide empty warehouse rows so the list is operational.
   * “Show empty warehouses” still surfaces virtual-zero rows for opening stock.
   */
  const includeZero =
    flat.includeZero === undefined ? false : (query.includeZero ?? false);

  const filterWarehouseId =
    "warehouseId" in query && query.warehouseId ? query.warehouseId : undefined;
  const filterQ = "q" in query && query.q ? query.q : undefined;
  const categoryId =
    "categoryId" in query && query.categoryId ? query.categoryId : undefined;
  const productFilters = {
    ...(categoryId ? { categoryId } : {}),
    belowReorder: query.belowReorder ?? false,
    noOpening: query.noOpening ?? false,
    noPrice: query.noPrice ?? false,
  };

  const [listResult, productResult, warehouses, categoriesResult] =
    await Promise.all([
      view === "locations"
        ? listInventoryBalances(user, store.id, {
            ...(filterWarehouseId ? { warehouseId: filterWarehouseId } : {}),
            ...(filterQ ? { q: filterQ } : {}),
            includeZero,
            lowStock: query.lowStock ?? false,
            page: query.page,
            pageSize: query.pageSize,
          })
        : Promise.resolve(null),
      view === "products"
        ? listInventoryProductSummaries(user, store.id, {
            ...(filterWarehouseId ? { warehouseId: filterWarehouseId } : {}),
            ...(filterQ ? { q: filterQ } : {}),
            filters: productFilters,
            page: query.page,
            pageSize: query.pageSize,
          })
        : Promise.resolve(null),
      prisma.warehouse.findMany({
        where: { storeId: store.id },
        select: { id: true, name: true, status: true },
        orderBy: [{ type: "asc" }, { name: "asc" }],
      }),
      listCategories(user, { storeId: store.id }),
    ]);

  const locationItems = listResult?.ok ? listResult.items : [];
  const locationTotal = listResult?.ok ? listResult.total : 0;
  const locationMetrics = listResult?.ok
    ? listResult.metrics
    : {
        locationCount: 0,
        zeroStockLocations: 0,
        lowStockLocations: 0,
        availableUnits: 0,
        reservedUnits: 0,
      };

  const productItems = productResult?.ok ? productResult.items : [];
  const productTotal = productResult?.ok ? productResult.total : 0;
  const productMetrics = productResult?.ok
    ? productResult.metrics
    : {
        productCount: 0,
        outOfStockProducts: 0,
        productsWithStock: 0,
        availableUnits: 0,
        reservedUnits: 0,
      };

  const categories =
    categoriesResult.ok
      ? categoriesResult.categories.map((c) => ({ id: c.id, name: c.name }))
      : [];

  return (
    <InventoryTable
      storeId={store.id}
      view={view}
      initialItems={locationItems}
      productItems={productItems}
      total={view === "products" ? productTotal : locationTotal}
      page={query.page}
      pageSize={query.pageSize}
      warehouses={warehouses}
      categories={categories}
      canWrite={await canInStore(user, "stock.write", store.id)}
      locationMetrics={locationMetrics}
      productMetrics={productMetrics}
      initialImportOpen={flat.import === "1"}
      filters={{
        ...(filterWarehouseId ? { warehouseId: filterWarehouseId } : {}),
        ...(filterQ ? { q: filterQ } : {}),
        includeZero,
        lowStock: query.lowStock ?? false,
        ...productFilters,
      }}
    />
  );
}
