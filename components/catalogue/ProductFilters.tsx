"use client";

import { SearchIcon } from "@/components/overview/OverviewIcons";
import { PRODUCT_LIFECYCLES } from "@/components/catalogue/product-types";
import type { CategoryOption } from "@/components/catalogue/product-types";
import {
  PRODUCT_LIST_FILTER_LABELS,
  type ProductListFilterFlags,
} from "@/lib/catalogue/product-list-filters";
import { FIELD_INPUT, FIELD_LABEL, FOCUS_RING } from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

type ProductFiltersProps = {
  query: string;
  statusFilter: string;
  statusCounts: Record<string, number>;
  totalCount: number;
  categories: CategoryOption[];
  listFilters: ProductListFilterFlags;
  onQueryChange: (value: string) => void;
  onStatusFilterChange: (value: string) => void;
  onListFiltersChange: (next: ProductListFilterFlags) => void;
};

/**
 * Client-side product list filters (search + lifecycle + readiness).
 */
export function ProductFilters({
  query,
  statusFilter,
  statusCounts,
  totalCount,
  categories,
  listFilters,
  onQueryChange,
  onStatusFilterChange,
  onListFiltersChange,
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
    (o) => o.count > 0 || o.status === statusFilter,
  );

  function toggleFlag(key: "belowReorder" | "noOpening" | "noPrice") {
    onListFiltersChange({
      ...listFilters,
      [key]: !listFilters[key],
    });
  }

  return (
    <div
      className="flex flex-col gap-3 border-b border-border py-3"
      role="search"
      aria-label="Product filters"
    >
      <div className="flex flex-col gap-3 @md:flex-row @md:items-center @md:justify-between">
        <label className="relative min-w-0 flex-1 @md:max-w-sm">
          <span className="sr-only">Search catalogue</span>
          <SearchIcon className="pointer-events-none absolute left-0 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            id="product-search"
            type="search"
            className={cn(
              "h-10 w-full border-0 border-b border-border bg-transparent pl-7 pr-1 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none",
              FOCUS_RING,
            )}
            value={query}
            placeholder="Search products or SKUs"
            onChange={(e) => onQueryChange(e.target.value)}
          />
        </label>

        <div
          role="group"
          aria-label="Lifecycle"
          className="flex flex-wrap items-center gap-x-5 gap-y-1"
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
                  "min-h-10 border-b-2 px-0.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {o.label}
                <span
                  className={cn(
                    "ml-1 tabular-nums text-xs",
                    active
                      ? "text-muted-foreground"
                      : "text-muted-foreground/70",
                  )}
                >
                  {o.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3 @md:flex-row @md:flex-wrap @md:items-end">
        <div className="space-y-1 @md:w-52">
          <label className={FIELD_LABEL} htmlFor="product-category">
            {PRODUCT_LIST_FILTER_LABELS.category}
          </label>
          <select
            id="product-category"
            className={cn(FIELD_INPUT, FOCUS_RING)}
            value={listFilters.categoryId ?? ""}
            onChange={(e) => {
              const { categoryId: _prev, ...rest } = listFilters;
              onListFiltersChange(
                e.target.value
                  ? { ...rest, categoryId: e.target.value }
                  : rest,
              );
            }}
          >
            <option value="">{PRODUCT_LIST_FILTER_LABELS.categoryAll}</option>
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
              htmlFor={`product-${key}`}
              className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
            >
              <input
                id={`product-${key}`}
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={listFilters[key]}
                onChange={() => toggleFlag(key)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
