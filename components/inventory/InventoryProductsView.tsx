"use client";

import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TD_NUMERIC,
  DATA_TH,
  DATA_TH_NUMERIC,
} from "@/lib/ui/app-shell-styles";
import { formatQty } from "@/lib/ui/format";
import type { ProductInventorySummary } from "@/components/inventory/inventory-types";
import { productStockStatusLabel } from "@/lib/inventory/product-inventory-summary";
import {
  productStockOpLabel,
  productStockOpMode,
} from "@/components/inventory/resolve-product-stock-op";

type InventoryProductsViewProps = {
  items: ProductInventorySummary[];
  hasActiveFilters: boolean;
  canWrite: boolean;
  canOpenStockOp: boolean;
  onOpenStockOp: (product: ProductInventorySummary) => void;
  onViewWarehouses: (product: ProductInventorySummary) => void;
};

/**
 * Product-level inventory table.
 * Primary CTA opens the stock op panel; By warehouse remains a quiet drill-down.
 */
export function InventoryProductsView({
  items,
  hasActiveFilters,
  canWrite,
  canOpenStockOp,
  onOpenStockOp,
  onViewWarehouses,
}: InventoryProductsViewProps) {
  function rowActions(row: ProductInventorySummary) {
    const mode = productStockOpMode(row);
    const label = productStockOpLabel(mode);
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canWrite ? (
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={!canOpenStockOp}
            title={
              canOpenStockOp
                ? undefined
                : "No active warehouse available for stock changes."
            }
            onClick={() => onOpenStockOp(row)}
          >
            {label}
          </button>
        ) : null}
        <button
          type="button"
          className={
            canWrite
              ? "text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              : BTN_GHOST
          }
          onClick={() => onViewWarehouses(row)}
        >
          By warehouse
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          Product stock
        </h2>
        <p className="text-xs text-muted-foreground">
          Active catalogue only. Filter by category, reorder, opening stock, or
          sell price — then set opening or receive from the row.
        </p>
      </div>

      <ul
        className="divide-y divide-border border-y border-border md:hidden"
        aria-label="Product stock summaries"
      >
        {items.length === 0 ? (
          <li className="py-3">
            {hasActiveFilters ? (
              <EmptyState
                title="No products match these filters"
                description="Clear search or change the product filter."
              />
            ) : (
              <EmptyState
                title="No active stockable products"
                description="Activate products on Products (and enable them for this store), then set opening stock here."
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
                  label={productStockStatusLabel(row)}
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
              <div className="mt-3">{rowActions(row)}</div>
            </li>
          ))
        )}
      </ul>

      <div
        className={`${DATA_TABLE_WRAP} hidden rounded-sm border border-border md:block`}
      >
        <table className={`${DATA_TABLE} min-w-[44rem]`}>
          <thead>
            <tr>
              <th className={DATA_TH}>Product</th>
              <th className={DATA_TH}>Status</th>
              <th className={DATA_TH_NUMERIC}>Available</th>
              <th className={DATA_TH_NUMERIC}>On hand</th>
              <th className={DATA_TH_NUMERIC}>Reserved</th>
              <th className={DATA_TH_NUMERIC}>Warehouses with stock</th>
              <th className={`${DATA_TH} text-right`}>
                <span className="sr-only">Actions</span>
              </th>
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
                      title="No active stockable products"
                      description="Activate products on Products (and enable them for this store), then set opening stock here."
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
                      label={productStockStatusLabel(row)}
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
                  <td className={`${DATA_TD} text-right`}>{rowActions(row)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
