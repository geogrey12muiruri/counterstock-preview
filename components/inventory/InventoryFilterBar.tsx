"use client";

import { useEffect, useRef, useState } from "react";
import { FIELD_INPUT, FIELD_LABEL, FOCUS_RING } from "@/lib/ui/app-shell-styles";
import { PRODUCT_LIST_FILTER_LABELS } from "@/lib/catalogue/product-list-filters";
import { cn } from "@/lib/utils";
import type {
  InventoryCategoryOption,
  InventoryTableFilters,
  InventoryView,
  InventoryWarehouseOption,
} from "@/components/inventory/inventory-types";

type InventoryFilterBarProps = {
  view: InventoryView;
  warehouses: InventoryWarehouseOption[];
  categories: InventoryCategoryOption[];
  filters: InventoryTableFilters;
  listSummary: string;
  onPushFilters: (next: Record<string, string | undefined>) => void;
};

/**
 * View-appropriate inventory filters.
 * URL updates are owned by the parent via onPushFilters.
 */
export function InventoryFilterBar({
  view,
  warehouses,
  categories,
  filters,
  listSummary,
  onPushFilters,
}: InventoryFilterBarProps) {
  const [searchDraft, setSearchDraft] = useState(filters.q ?? "");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSearchDraft(filters.q ?? "");
  }, [filters.q]);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  function onWarehouseChange(warehouseId: string) {
    onPushFilters({
      warehouseId: warehouseId || undefined,
      page: "1",
    });
  }

  function onSearchChange(value: string) {
    setSearchDraft(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      onPushFilters({
        q: value.trim() || undefined,
        page: "1",
      });
    }, 280);
  }

  function flushSearch() {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    onPushFilters({
      q: searchDraft.trim() || undefined,
      page: "1",
    });
  }

  function clearSearch() {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setSearchDraft("");
    onPushFilters({ q: undefined, page: "1" });
  }

  function toggleFlag(
    key: "belowReorder" | "noOpening" | "noPrice",
    checked: boolean,
  ) {
    onPushFilters({
      [key]: checked ? "1" : undefined,
      page: "1",
    });
  }

  return (
    <div
      className="flex flex-col gap-3 border-y border-border bg-surface/30 px-3 py-3 sm:flex-row sm:flex-wrap sm:items-end"
      role="search"
      aria-label="Inventory filters"
    >
      <div className="space-y-1 sm:w-52">
        <label className={FIELD_LABEL} htmlFor="inv-wh">
          Warehouse
        </label>
        <select
          id="inv-wh"
          value={filters.warehouseId ?? ""}
          className={cn(FIELD_INPUT, FOCUS_RING)}
          onChange={(e) => onWarehouseChange(e.target.value)}
        >
          <option value="">All warehouses</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {w.status !== "active" ? " (inactive)" : ""}
            </option>
          ))}
        </select>
      </div>

      <div className="min-w-0 flex-1 space-y-1 sm:min-w-[14rem]">
        <label className={FIELD_LABEL} htmlFor="inv-q">
          Search
        </label>
        <div className="relative">
          <input
            id="inv-q"
            value={searchDraft}
            placeholder="SKU or product name…"
            className={cn(FIELD_INPUT, "pr-16", FOCUS_RING)}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                flushSearch();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                clearSearch();
              }
            }}
          />
          {searchDraft ? (
            <button
              type="button"
              className="absolute inset-y-0 right-1 my-auto h-7 rounded-sm px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={clearSearch}
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {view === "locations" ? (
        <div className="flex flex-wrap items-center gap-4 pb-0.5">
          <label
            htmlFor="inv-include-zero"
            className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
            title="Show products with no balance yet so you can set opening stock"
          >
            <input
              id="inv-include-zero"
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={filters.includeZero}
              onChange={(e) =>
                onPushFilters({
                  includeZero: e.target.checked ? "1" : undefined,
                  page: "1",
                })
              }
            />
            <span>Show empty warehouses</span>
          </label>
          <label
            htmlFor="inv-low-stock"
            className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
            title="At or below store reorder point"
          >
            <input
              id="inv-low-stock"
              type="checkbox"
              className="h-4 w-4 accent-warning"
              checked={filters.lowStock}
              onChange={(e) =>
                onPushFilters({
                  lowStock: e.target.checked ? "1" : undefined,
                  page: "1",
                })
              }
            />
            <span>Running low only</span>
          </label>
        </div>
      ) : (
        <>
          <div className="space-y-1 sm:w-52">
            <label className={FIELD_LABEL} htmlFor="inv-category">
              {PRODUCT_LIST_FILTER_LABELS.category}
            </label>
            <select
              id="inv-category"
              className={cn(FIELD_INPUT, FOCUS_RING)}
              value={filters.categoryId ?? ""}
              onChange={(e) =>
                onPushFilters({
                  categoryId: e.target.value || undefined,
                  page: "1",
                })
              }
            >
              <option value="">
                {PRODUCT_LIST_FILTER_LABELS.categoryAll}
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-4 pb-0.5">
            {(
              [
                ["belowReorder", PRODUCT_LIST_FILTER_LABELS.belowReorder],
                ["noOpening", PRODUCT_LIST_FILTER_LABELS.noOpening],
                ["noPrice", PRODUCT_LIST_FILTER_LABELS.noPrice],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                htmlFor={`inv-${key}`}
                className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
              >
                <input
                  id={`inv-${key}`}
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={filters[key]}
                  onChange={(e) => toggleFlag(key, e.target.checked)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </>
      )}

      <p
        className="w-full text-xs tabular-nums text-muted-foreground sm:ml-auto sm:w-auto sm:pb-2"
        aria-live="polite"
      >
        {listSummary}
      </p>
    </div>
  );
}
