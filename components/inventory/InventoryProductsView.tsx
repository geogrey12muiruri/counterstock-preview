"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  BTN_GHOST,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TD_NUMERIC,
  DATA_TH,
  DATA_TH_NUMERIC,
} from "@/lib/ui/app-shell-styles";
import { formatQty } from "@/lib/ui/format";
import type {
  InventoryProductFilter,
  ProductInventorySummary,
} from "@/components/inventory/inventory-types";

type InventoryProductsViewProps = {
  items: ProductInventorySummary[];
  hasActiveFilters: boolean;
  productFilter: InventoryProductFilter;
};

function sectionCopy(filter: InventoryProductFilter): {
  title: string;
  description: string;
} {
  switch (filter) {
    case "outOfStock":
      return {
        title: "Products requiring replenishment",
        description:
          "Nothing left to sell across warehouses. Open a product’s warehouses to set opening stock, receive, or adjust.",
      };
    case "hasZeroLocations":
      return {
        title: "Empty in some warehouses",
        description:
          "Stock exists somewhere, but at least one warehouse is empty. Manage at warehouses to receive or set opening.",
      };
    default:
      return {
        title: "Product stock",
        description:
          "Totals across warehouses. Opening, receive, adjust, and history run on a product at a specific warehouse — use Manage stock.",
      };
  }
}

/**
 * Product-level inventory table.
 * Aggregate view — stock mutations happen on By warehouse rows.
 */
export function InventoryProductsView({
  items,
  hasActiveFilters,
  productFilter,
}: InventoryProductsViewProps) {
  const router = useRouter();
  const section = sectionCopy(productFilter);

  function manageAtWarehouses(row: ProductInventorySummary) {
    const params = new URLSearchParams({
      view: "locations",
      q: row.skuCode,
      includeZero: "1",
      page: "1",
    });
    router.push(`/workspace/inventory?${params.toString()}`);
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {section.title}
        </h2>
        <p className="text-xs text-muted-foreground">{section.description}</p>
      </div>

      <ul className="divide-y divide-border border-y border-border md:hidden" aria-label="Product stock summaries">
        {items.length === 0 ? (
          <li className="py-3">
            {hasActiveFilters ? (
              <EmptyState
                title="No products match these filters"
                description="Clear search or change the product filter."
              />
            ) : (
              <EmptyState
                title="No stockable products"
                description="Enable products for this store, or switch to By warehouse to set opening stock."
              />
            )}
          </li>
        ) : (
          items.map((row) => (
            <li key={row.productKey} className="min-w-0 py-4">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
                    {row.productName}
                  </p>
                  <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
                    {row.skuCode}
                  </p>
                </div>
                <StatusBadge
                  status={row.stockStatus}
                  label={
                    row.stockStatus === "zero"
                      ? "Need restocking"
                      : "Ready to sell"
                  }
                />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Available</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {formatQty(row.totalAvailable)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted-foreground">On hand</dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                    {formatQty(row.totalOnHand)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Reserved</dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                    {formatQty(row.totalReserved)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted-foreground">
                    Warehouses with stock
                  </dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                    {formatQty(row.stockedLocations)} of{" "}
                    {formatQty(row.locationCount)}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                className={`${BTN_GHOST} mt-3 min-h-11 w-full`}
                onClick={() => manageAtWarehouses(row)}
              >
                Manage stock
              </button>
            </li>
          ))
        )}
      </ul>

      <div className={`${DATA_TABLE_WRAP} hidden rounded-sm border border-border md:block`}>
        <table className={`${DATA_TABLE} min-w-[44rem]`}>
          <thead>
            <tr>
              <th className={DATA_TH}>Product</th>
              <th className={DATA_TH}>Status</th>
              <th className={DATA_TH_NUMERIC}>Available</th>
              <th className={DATA_TH_NUMERIC}>On hand</th>
              <th className={DATA_TH_NUMERIC}>Reserved</th>
              <th className={DATA_TH_NUMERIC}>Warehouses with stock</th>
              <th className={`${DATA_TH} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td className={DATA_TD} colSpan={7}>
                  {hasActiveFilters ? (
                    <EmptyState
                      title="No products match these filters"
                      description="Clear search or change the product filter."
                    />
                  ) : (
                    <EmptyState
                      title="No stockable products"
                      description="Enable products for this store, or switch to By warehouse to set opening stock."
                    />
                  )}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.productKey}>
                  <td className={`${DATA_TD} max-w-[18rem]`}>
                    <span className="line-clamp-2 font-medium leading-snug text-foreground">
                      {row.productName}
                    </span>
                    <span
                      className={`mt-0.5 block truncate font-mono text-xs ${DATA_TD_MUTED}`}
                      title={row.skuCode}
                    >
                      {row.skuCode}
                    </span>
                  </td>
                  <td className={DATA_TD}>
                    <StatusBadge
                      status={row.stockStatus}
                      label={
                        row.stockStatus === "zero"
                          ? "Need restocking"
                          : "Ready to sell"
                      }
                    />
                  </td>
                  <td className={`${DATA_TD_NUMERIC} font-semibold`}>
                    {formatQty(row.totalAvailable)}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    {formatQty(row.totalOnHand)}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    {formatQty(row.totalReserved)}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    <span className="tabular-nums">
                      {formatQty(row.stockedLocations)}
                    </span>
                    <span className={`${DATA_TD_MUTED} font-normal`}>
                      {" "}
                      of {formatQty(row.locationCount)}
                    </span>
                  </td>
                  <td className={`${DATA_TD} text-right`}>
                    <button
                      type="button"
                      className={BTN_GHOST}
                      onClick={() => manageAtWarehouses(row)}
                    >
                      Manage stock
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
