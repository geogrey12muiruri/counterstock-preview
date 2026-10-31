"use client";

import { SearchIcon } from "@/components/overview/OverviewIcons";
import { PRODUCT_LIFECYCLES } from "@/components/catalogue/product-types";
import {
  SEGMENTED,
  SEGMENTED_ITEM,
  SEGMENTED_ITEM_ACTIVE,
  SEGMENTED_ITEM_IDLE,
  SURFACE_CONTROL,
  SURFACE_TOOLBAR,
} from "@/lib/ui/data-surface-styles";
import { cn } from "@/lib/utils";

type ProductFiltersProps = {
  query: string;
  statusFilter: string;
  statusCounts: Record<string, number>;
  totalCount: number;
  onQueryChange: (value: string) => void;
  onStatusFilterChange: (value: string) => void;
};

/**
 * Client-side product list filters (search + lifecycle status).
 * Does not change server query semantics. Lifecycle is a segmented switch on
 * wide sections and a select on narrow ones, so neither ever scrolls sideways.
 */
export function ProductFilters({
  query,
  statusFilter,
  statusCounts,
  totalCount,
  onQueryChange,
  onStatusFilterChange,
}: ProductFiltersProps) {
  const options = [
    { status: "all", label: "All", count: totalCount },
    ...PRODUCT_LIFECYCLES.map((l) => ({
      status: l.status,
      label: l.label,
      count: statusCounts[l.status] ?? 0,
    })),
  ];
  const visibleTabs = options.filter(
    (o) => o.status === "all" || o.count > 0 || o.status === statusFilter,
  );

  return (
    <div
      className={cn(
        SURFACE_TOOLBAR,
        "flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between",
      )}
      role="search"
      aria-label="Product filters"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2 @md:flex-row">
        <label className="relative min-w-0 flex-1 @3xl:max-w-sm">
          <span className="sr-only">Search catalogue</span>
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            id="product-search"
            type="search"
            className={cn(SURFACE_CONTROL, "w-full pl-9 pr-3")}
            value={query}
            placeholder="Search products or SKUs"
            onChange={(e) => onQueryChange(e.target.value)}
          />
        </label>
        <label className="shrink-0 @md:w-48 @3xl:hidden">
          <span className="sr-only">Lifecycle</span>
          <select
            id="product-status-filter"
            className={cn(SURFACE_CONTROL, "w-full px-3")}
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            {options.map((o) => (
              <option key={o.status} value={o.status}>
                {o.status === "all" ? "All statuses" : o.label} ({o.count})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        role="group"
        aria-label="Lifecycle"
        className={cn(SEGMENTED, "hidden @3xl:inline-flex")}
      >
        {visibleTabs.map((o) => {
          const active = statusFilter === o.status;
          return (
            <button
              key={o.status}
              type="button"
              aria-pressed={active}
              onClick={() => onStatusFilterChange(o.status)}
              className={cn(
                SEGMENTED_ITEM,
                active ? SEGMENTED_ITEM_ACTIVE : SEGMENTED_ITEM_IDLE,
              )}
            >
              {o.label}
              <span
                className={cn(
                  "tabular-nums",
                  active ? "text-white/70" : "text-muted-foreground/70",
                )}
              >
                {o.count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
