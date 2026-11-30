"use client";

import Link from "next/link";
import { useRef } from "react";
import {
  ArrowRightIcon,
  SearchIcon,
} from "@/components/overview/OverviewIcons";
import {
  OVERVIEW_BADGE,
  OVERVIEW_LINK,
  OVERVIEW_ROW,
  OVERVIEW_SECTION_COUNT,
  OVERVIEW_SECTION_HEADER,
  OVERVIEW_SECTION_TITLE,
  OVERVIEW_SECTION_TOOLBAR,
  OVERVIEW_STACK,
  OVERVIEW_STACK_FACTS,
  OVERVIEW_STACK_FACT_LABEL,
  OVERVIEW_STACK_FACT_VALUE,
  OVERVIEW_STACK_ITEM,
  OVERVIEW_SURFACE,
  OVERVIEW_TABLE,
  OVERVIEW_TABLE_FRAME,
  OVERVIEW_TD,
  OVERVIEW_TD_MUTED,
  OVERVIEW_TD_NUM,
  OVERVIEW_TH,
  OVERVIEW_TH_NUM,
  TONE,
} from "@/components/overview/overview-styles";
import type { OverviewInventoryRow } from "@/server/overview/overview-dashboard-query";
import {
  SEGMENTED,
  SEGMENTED_ITEM,
  SEGMENTED_ITEM_ACTIVE,
  SEGMENTED_ITEM_IDLE,
  SURFACE_CONTROL,
} from "@/lib/ui/data-surface-styles";
import { formatQty } from "@/lib/ui/format";
import { cn } from "@/lib/utils";

type InventoryFilters = {
  warehouseId?: string;
  q?: string;
  includeZero: boolean;
  lowStock: boolean;
};

type OverviewInventorySectionProps = {
  rows: OverviewInventoryRow[];
  warehouses: Array<{ id: string; name: string; status: string }>;
  canReadStock: boolean;
  filters: InventoryFilters;
};

type View = "all" | "low" | "hideEmpty";

const VIEWS: Array<{ id: View; label: string }> = [
  { id: "all", label: "All" },
  { id: "low", label: "Running low" },
  { id: "hideEmpty", label: "In stock" },
];

const HEALTH = {
  ok: { label: "Healthy", tone: TONE.teal },
  low: { label: "Low", tone: TONE.amber },
  zero: { label: "Out", tone: TONE.danger },
} as const;

function activeView(filters: InventoryFilters): View {
  if (filters.lowStock) return "low";
  if (!filters.includeZero) return "hideEmpty";
  return "all";
}

function viewHref(view: View, filters: InventoryFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.warehouseId) params.set("warehouseId", filters.warehouseId);
  if (view === "low") params.set("lowStock", "1");
  if (view === "hideEmpty") params.set("includeZero", "0");
  const query = params.toString();
  return query ? `/workspace/overview?${query}` : "/workspace/overview";
}

function HealthBadge({
  status,
}: {
  status: OverviewInventoryRow["stockStatus"];
}) {
  const health = HEALTH[status];
  return (
    <span className={cn(OVERVIEW_BADGE, health.tone.badge)}>
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full", health.tone.dot)}
      />
      {health.label}
    </span>
  );
}

function LevelBar({ row }: { row: OverviewInventoryRow }) {
  return (
    <span
      aria-hidden
      className="block h-1.5 overflow-hidden rounded-full bg-surface-muted"
    >
      <span
        className={cn(
          "block h-full rounded-full",
          HEALTH[row.stockStatus].tone.bar,
        )}
        style={{ width: `${stockFill(row)}%` }}
      />
    </span>
  );
}

function stockFill(row: OverviewInventoryRow): number {
  if (row.quantityAvailable <= 0) return 0;
  const target = Math.max((row.reorderPoint ?? 0) * 2, row.quantityOnHand, 1);
  return Math.min(100, Math.max(4, (row.quantityAvailable / target) * 100));
}

export function OverviewInventorySection({
  rows,
  warehouses,
  canReadStock,
  filters,
}: OverviewInventorySectionProps) {
  const formRef = useRef<HTMLFormElement>(null);

  if (!canReadStock) return null;

  const view = activeView(filters);
  const filtered = Boolean(filters.q || filters.warehouseId || view !== "all");

  return (
    <section
      aria-labelledby="overview-inventory-heading"
      className={OVERVIEW_SURFACE}
    >
      <div className={OVERVIEW_SECTION_HEADER}>
        <h2 id="overview-inventory-heading" className={OVERVIEW_SECTION_TITLE}>
          Inventory situation
          <span className={OVERVIEW_SECTION_COUNT}>{rows.length}</span>
        </h2>
        <Link href="/workspace/inventory" className={OVERVIEW_LINK}>
          Open inventory
          <ArrowRightIcon className="size-3.5" />
        </Link>
      </div>

      <div
        className={cn(
          OVERVIEW_SECTION_TOOLBAR,
          "flex flex-col gap-2 @2xl:flex-row @2xl:items-center",
        )}
      >
        <form
          ref={formRef}
          action="/workspace/overview"
          method="get"
          className="flex min-w-0 flex-1 flex-col gap-2 @md:flex-row"
        >
          {filters.lowStock ? (
            <input type="hidden" name="lowStock" value="1" />
          ) : null}
          {!filters.includeZero ? (
            <input type="hidden" name="includeZero" value="0" />
          ) : null}
          <label className="relative min-w-0 flex-1 @4xl:max-w-sm">
            <span className="sr-only">Search products or SKUs</span>
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              name="q"
              type="search"
              placeholder="Search products or SKUs"
              defaultValue={filters.q ?? ""}
              className={cn(SURFACE_CONTROL, "w-full pl-9 pr-3")}
            />
          </label>
          {warehouses.length > 1 ? (
            <label className="shrink-0 @md:w-52">
              <span className="sr-only">Warehouse</span>
              <select
                name="warehouseId"
                defaultValue={filters.warehouseId ?? ""}
                onChange={() => formRef.current?.requestSubmit()}
                className={cn(SURFACE_CONTROL, "w-full px-3")}
              >
                <option value="">All warehouses</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                    {warehouse.status !== "active" ? " (inactive)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : filters.warehouseId ? (
            <input
              type="hidden"
              name="warehouseId"
              value={filters.warehouseId}
            />
          ) : null}
        </form>

        <nav
          aria-label="Inventory view"
          className={cn(SEGMENTED, "self-start @2xl:self-auto")}
        >
          {VIEWS.map((option) => (
            <Link
              key={option.id}
              href={viewHref(option.id, filters)}
              aria-current={view === option.id ? "page" : undefined}
              scroll={false}
              className={cn(
                SEGMENTED_ITEM,
                view === option.id ? SEGMENTED_ITEM_ACTIVE : SEGMENTED_ITEM_IDLE,
              )}
            >
              {option.label}
            </Link>
          ))}
        </nav>
      </div>

      {rows.length === 0 ? (
        <div className="border-t border-border/70 px-4 py-10 text-center">
          <p className="text-sm font-medium text-foreground">
            {filtered ? "Nothing matches this view" : "No stock recorded yet"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {filtered
              ? "Try a different search or switch back to All."
              : "Add products and opening stock, and they will show up here."}
          </p>
        </div>
      ) : (
        <>
          <ul className={cn(OVERVIEW_STACK, "border-t border-border/70")}>
            {rows.map((row) => (
              <li key={row.id ?? `${row.skuCode}-${row.warehouseName}`}>
                <Link href={row.href} className={OVERVIEW_STACK_ITEM}>
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-medium text-foreground">
                        {row.productName}
                      </span>
                      <span className="block break-words text-xs text-muted-foreground">
                        <span className="font-mono">{row.skuCode}</span>
                        {" · "}
                        {row.warehouseName}
                      </span>
                    </span>
                    <span className="shrink-0">
                      <HealthBadge status={row.stockStatus} />
                    </span>
                  </span>
                  <span className={OVERVIEW_STACK_FACTS}>
                    <span>
                      <span className={OVERVIEW_STACK_FACT_LABEL}>On hand</span>
                      <span className={OVERVIEW_STACK_FACT_VALUE}>
                        {formatQty(row.quantityOnHand)}
                      </span>
                    </span>
                    <span>
                      <span className={OVERVIEW_STACK_FACT_LABEL}>
                        Available
                      </span>
                      <span
                        className={cn(
                          OVERVIEW_STACK_FACT_VALUE,
                          "font-semibold",
                        )}
                      >
                        {formatQty(row.quantityAvailable)}
                      </span>
                    </span>
                    <span>
                      <span className={OVERVIEW_STACK_FACT_LABEL}>
                        Reorder at
                      </span>
                      <span className={OVERVIEW_STACK_FACT_VALUE}>
                        {row.reorderPoint == null
                          ? "—"
                          : formatQty(row.reorderPoint)}
                      </span>
                    </span>
                  </span>
                  <span className="mt-3 block">
                    <LevelBar row={row} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div className={OVERVIEW_TABLE_FRAME}>
            <table className={OVERVIEW_TABLE}>
              <thead>
                <tr>
                  <th className={OVERVIEW_TH}>Product</th>
                  <th className={OVERVIEW_TH}>Warehouse</th>
                  <th className={OVERVIEW_TH_NUM}>On hand</th>
                  <th className={OVERVIEW_TH_NUM}>Available</th>
                  <th className={cn(OVERVIEW_TH_NUM, "hidden @4xl:table-cell")}>
                    Reorder at
                  </th>
                  <th
                    className={cn(OVERVIEW_TH, "hidden w-44 @5xl:table-cell")}
                  >
                    Level
                  </th>
                  <th className={OVERVIEW_TH}>Status</th>
                  <th className={cn(OVERVIEW_TH, "w-10")}>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id ?? `${row.skuCode}-${row.warehouseName}`}
                    className={OVERVIEW_ROW}
                  >
                    <td className={OVERVIEW_TD}>
                      <Link
                        href={row.href}
                        className="block font-medium text-foreground hover:text-primary"
                      >
                        {row.productName}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {row.skuCode}
                      </span>
                    </td>
                    <td className={OVERVIEW_TD_MUTED}>{row.warehouseName}</td>
                    <td className={OVERVIEW_TD_NUM}>
                      {formatQty(row.quantityOnHand)}
                    </td>
                    <td className={cn(OVERVIEW_TD_NUM, "font-semibold")}>
                      {formatQty(row.quantityAvailable)}
                    </td>
                    <td
                      className={cn(
                        OVERVIEW_TD_NUM,
                        "hidden text-muted-foreground @4xl:table-cell",
                      )}
                    >
                      {row.reorderPoint == null
                        ? "—"
                        : formatQty(row.reorderPoint)}
                    </td>
                    <td className={cn(OVERVIEW_TD, "hidden @5xl:table-cell")}>
                      <LevelBar row={row} />
                    </td>
                    <td className={OVERVIEW_TD}>
                      <HealthBadge status={row.stockStatus} />
                    </td>
                    <td className={cn(OVERVIEW_TD, "text-right")}>
                      <Link
                        href={row.href}
                        aria-label={`Open ${row.productName} in ${row.warehouseName}`}
                        className="inline-flex text-muted-foreground transition group-hover:text-foreground"
                      >
                        <ArrowRightIcon className="size-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
