"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { EmptyState } from "@/components/shared/EmptyState";
import {
  RowActionsMenu,
  type RowActionItem,
} from "@/components/shared/RowActionsMenu";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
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
import type {
  InventoryRow,
  InventoryStockOpMode,
  InventoryWarehouseOption,
} from "@/components/inventory/inventory-types";

type InventoryLocationsViewProps = {
  items: InventoryRow[];
  warehouses: InventoryWarehouseOption[];
  canWrite: boolean;
  includeZero: boolean;
  lowStockOnly: boolean;
  hasActiveFilters: boolean;
  onOpenOp: (op: InventoryStockOpMode, row: InventoryRow) => void;
};

function stockStatusLabel(status: InventoryRow["stockStatus"]): string {
  switch (status) {
    case "zero":
      return "Out of stock";
    case "low":
      return "Reorder now";
    default:
      return "Healthy";
  }
}

/**
 * Warehouse stock table — one row = one product at one warehouse.
 * Primary next action is a visible button; Adjust / History stay in ⋮.
 */
export function InventoryLocationsView({
  items,
  warehouses,
  canWrite,
  includeZero,
  lowStockOnly,
  hasActiveFilters,
  onOpenOp,
}: InventoryLocationsViewProps) {
  const router = useRouter();
  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.status === "active"),
    [warehouses],
  );

  const title = lowStockOnly
    ? "Products requiring replenishment"
    : "Stock by warehouse";
  const description = lowStockOnly
    ? "At or below reorder point. Receive or Adjust from the row, or open History."
    : includeZero
      ? "Active products only. Set opening (first time) or Receive from the row."
      : "Stocked warehouses only. Show empty warehouses to Set opening for active products.";

  function primaryOp(row: InventoryRow): {
    mode: InventoryStockOpMode;
    label: string;
    disabled: boolean;
  } | null {
    if (!canWrite) return null;
    if (!row.hasOpening) {
      return {
        mode: "opening",
        label: "Set opening",
        disabled: !activeWarehouses.some((w) => w.id === row.warehouseId),
      };
    }
    return { mode: "receive", label: "Receive", disabled: false };
  }

  function menuActions(row: InventoryRow): RowActionItem[] {
    return [
      ...(row.id
        ? [
            {
              id: "history",
              label: "History",
              onSelect: () => router.push(`/workspace/inventory/${row.id}`),
            },
          ]
        : []),
      ...(canWrite && row.hasOpening
        ? [
            {
              id: "adjust",
              label: "Adjust",
              onSelect: () => onOpenOp("adjust", row),
            },
          ]
        : []),
    ];
  }

  function rowControls(row: InventoryRow) {
    const primary = primaryOp(row);
    const menu = menuActions(row);
    if (!primary && menu.length === 0) {
      return <span className={DATA_TD_MUTED}>—</span>;
    }
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {primary ? (
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={primary.disabled}
            onClick={() => onOpenOp(primary.mode, row)}
          >
            {primary.label}
          </button>
        ) : null}
        {menu.length > 0 ? (
          <RowActionsMenu
            label={`More actions for ${row.productName} at ${row.warehouseName}`}
            items={menu}
          />
        ) : null}
      </div>
    );
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>

      <ul
        className="divide-y divide-border border-y border-border md:hidden"
        aria-label="Stock by warehouse"
      >
        {items.length === 0 ? (
          <li className="py-3">
            {!includeZero ? (
              <EmptyState
                title="No stock in these warehouses"
                description="Turn on “Show empty warehouses” to see products with no stock yet, or import opening stock."
              />
            ) : hasActiveFilters ? (
              <EmptyState
                title="Nothing matches these filters"
                description="Clear search, change warehouse, or turn off “Running low only”."
              />
            ) : (
              <EmptyState
                title="No warehouse stock yet"
                description="Import stock or set opening quantities for a product at a warehouse."
              />
            )}
          </li>
        ) : (
          items.map((row) => (
            <li
              key={`${row.warehouseId}-${row.skuId}`}
              className="min-w-0 py-4"
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
                    {row.productName}
                  </p>
                  <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
                    {row.skuCode}
                  </p>
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    {row.warehouseName}
                  </p>
                </div>
                <StatusBadge
                  status={row.stockStatus}
                  label={stockStatusLabel(row.stockStatus)}
                />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">On hand</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {formatQty(row.quantityOnHand)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted-foreground">Available</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {formatQty(row.quantityAvailable)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Reorder point
                  </dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                    {row.reorderPoint != null
                      ? formatQty(row.reorderPoint)
                      : "—"}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted-foreground">Reserved</dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                    {formatQty(row.quantityReserved ?? 0)}
                  </dd>
                </div>
              </dl>
              <div className="mt-3">{rowControls(row)}</div>
            </li>
          ))
        )}
      </ul>

      <div
        className={`${DATA_TABLE_WRAP} hidden rounded-sm border border-border md:block`}
      >
        <table className={`${DATA_TABLE} min-w-[56rem]`}>
          <thead>
            <tr>
              <th className={DATA_TH}>Product</th>
              <th className={DATA_TH}>Warehouse</th>
              <th className={DATA_TH}>Status</th>
              <th className={DATA_TH_NUMERIC}>On hand</th>
              <th className={DATA_TH_NUMERIC}>Reorder point</th>
              <th className={DATA_TH_NUMERIC}>Available</th>
              <th className={DATA_TH_NUMERIC}>Reserved</th>
              <th className={`${DATA_TH} text-right`}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td className={DATA_TD} colSpan={8}>
                  {!includeZero ? (
                    <EmptyState
                      title="No stock in these warehouses"
                      description="Turn on “Show empty warehouses” to see products with no stock yet, or import opening stock."
                    />
                  ) : hasActiveFilters ? (
                    <EmptyState
                      title="Nothing matches these filters"
                      description="Clear search, change warehouse, or turn off “Running low only”."
                    />
                  ) : (
                    <EmptyState
                      title="No warehouse stock yet"
                      description="Import stock or set opening quantities for a product at a warehouse."
                    />
                  )}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={`${row.warehouseId}-${row.skuId}`}>
                  <td className={`${DATA_TD} max-w-[16rem]`}>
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
                    <span className="font-medium text-foreground">
                      {row.warehouseName}
                    </span>
                  </td>
                  <td className={DATA_TD}>
                    <StatusBadge
                      status={row.stockStatus}
                      label={stockStatusLabel(row.stockStatus)}
                    />
                  </td>
                  <td className={`${DATA_TD_NUMERIC} font-semibold`}>
                    {formatQty(row.quantityOnHand)}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    {row.reorderPoint != null ? (
                      formatQty(row.reorderPoint)
                    ) : (
                      <span className={DATA_TD_MUTED}>—</span>
                    )}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    {formatQty(row.quantityAvailable)}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    {formatQty(row.quantityReserved ?? 0)}
                  </td>
                  <td className={`${DATA_TD} text-right`}>{rowControls(row)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
