"use client";

import { SearchIcon } from "@/components/overview/OverviewIcons";
import { PRODUCT_LIFECYCLES } from "@/components/catalogue/product-types";
import { FOCUS_RING } from "@/lib/ui/app-shell-styles";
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
 * Does not change server query semantics. Search and lifecycle controls stay
 * in a single, lightweight toolbar at every section width.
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
    (o) => o.count > 0 || o.status === statusFilter,
  );

  return (
    <div
      className="flex flex-col gap-3 border-b border-border py-3 @md:flex-row @md:items-center @md:justify-between"
      role="search"
      aria-label="Product filters"
    >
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
                  active ? "text-muted-foreground" : "text-muted-foreground/70",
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
