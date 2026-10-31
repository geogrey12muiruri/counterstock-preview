import Link from "next/link";
import { formatQty } from "@/lib/ui/format";
import type {
  InventoryLocationMetrics,
  InventoryProductMetrics,
  InventoryView,
} from "@/components/inventory/inventory-types";
import { cn } from "@/lib/utils";

type InventoryHealthSummaryProps = {
  view: InventoryView;
  warehouseLabel: string;
  locationMetrics: InventoryLocationMetrics;
  productMetrics: InventoryProductMetrics;
};

type HealthCell = {
  label: string;
  value: string;
  /** Short business reading of the number — not schema jargon. */
  subtext: string;
  emphasize?: boolean;
  tone?: "danger" | "warning" | "success";
  href?: string;
};

function pct(part: number, whole: number): string {
  if (whole <= 0) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

/**
 * Attention strip inspired by inventory ops references:
 * count + plain interpretive subtext → decision or filter.
 * Full filtered set only. No mixed-unit vanity totals. No charts.
 */
export function InventoryHealthSummary({
  view,
  warehouseLabel,
  locationMetrics,
  productMetrics,
}: InventoryHealthSummaryProps) {
  const stockedBalances = Math.max(
    0,
    locationMetrics.locationCount - locationMetrics.zeroStockLocations,
  );
  const catalog = productMetrics.productCount;

  const cells: HealthCell[] =
    view === "products"
      ? [
          {
            label: "Need restocking",
            value: formatQty(productMetrics.outOfStockProducts),
            subtext:
              catalog > 0
                ? `${pct(productMetrics.outOfStockProducts, catalog)} of products · nothing left to sell`
                : "No products in this view",
            emphasize: productMetrics.outOfStockProducts > 0,
            tone: "danger",
            href: "/workspace/inventory?view=products&productFilter=outOfStock",
          },
          {
            label: "Ready to sell",
            value: formatQty(productMetrics.productsWithStock),
            subtext:
              catalog > 0
                ? `${pct(productMetrics.productsWithStock, catalog)} of products · stock on hand`
                : "No products in this view",
            emphasize: productMetrics.productsWithStock > 0,
            tone: "success",
          },
          {
            label: "Held for orders",
            value: formatQty(productMetrics.reservedUnits),
            subtext:
              productMetrics.reservedUnits > 0
                ? "Units reserved for confirmed sales"
                : "No confirmed-order holds",
            emphasize: productMetrics.reservedUnits > 0,
            tone: "warning",
          },
        ]
      : [
          {
            label: "Running low",
            value: formatQty(locationMetrics.lowStockLocations),
            subtext:
              locationMetrics.lowStockLocations > 0
                ? "At or below reorder point · replenish soon"
                : "Nothing below reorder point",
            emphasize: locationMetrics.lowStockLocations > 0,
            tone: "warning",
            href: "/workspace/inventory?view=locations&lowStock=1",
          },
          {
            label: "Out of stock here",
            value: formatQty(locationMetrics.zeroStockLocations),
            subtext:
              locationMetrics.zeroStockLocations > 0
                ? "Product empty at that warehouse"
                : "No empty warehouse rows in this view",
            emphasize: locationMetrics.zeroStockLocations > 0,
            tone: "danger",
            href: "/workspace/inventory?view=locations&includeZero=1",
          },
          {
            label: "Stocked here",
            value: formatQty(stockedBalances),
            subtext:
              stockedBalances > 0
                ? "Warehouse rows with stock on hand"
                : "No stocked warehouse rows in this view",
            emphasize: stockedBalances > 0,
            tone: "success",
          },
          {
            label: "Held for orders",
            value: formatQty(locationMetrics.reservedUnits),
            subtext:
              locationMetrics.reservedUnits > 0
                ? "Units reserved for confirmed sales"
                : "No confirmed-order holds",
            emphasize: locationMetrics.reservedUnits > 0,
            tone: "warning",
          },
        ];

  return (
    <section className="space-y-2" aria-label="Inventory attention">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
            Attention
          </span>
          <p className="text-sm text-muted-foreground">
            Replenishment signals · {warehouseLabel}
          </p>
        </div>
        {view === "products" && catalog > 0 ? (
          <p className="text-xs tabular-nums text-muted-foreground">
            {formatQty(catalog)} products in catalogue view
          </p>
        ) : null}
      </div>

      <dl
        className={cn(
          "grid overflow-hidden rounded-sm border border-border",
          view === "products"
            ? "grid-cols-1 sm:grid-cols-3"
            : "grid-cols-2 lg:grid-cols-4",
        )}
      >
        {cells.map((cell, index) => (
          <div
            key={cell.label}
            className={cn(
              "bg-surface px-3 py-3",
              index < cells.length - 1 &&
                "border-b border-border sm:border-b-0 sm:border-r",
            )}
          >
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {cell.label}
            </dt>
            <dd className="mt-1.5">
              {cell.href ? (
                <Link
                  href={cell.href}
                  className={cn(
                    "text-xl font-semibold tabular-nums tracking-tight transition hover:text-primary",
                    cell.emphasize && cell.tone === "danger" && "text-danger",
                    cell.emphasize && cell.tone === "warning" && "text-warning",
                    cell.emphasize && cell.tone === "success" && "text-success",
                    !cell.emphasize && "text-foreground",
                  )}
                >
                  {cell.value}
                </Link>
              ) : (
                <span
                  className={cn(
                    "text-xl font-semibold tabular-nums",
                    cell.emphasize && cell.tone === "danger" && "text-danger",
                    cell.emphasize && cell.tone === "warning" && "text-warning",
                    cell.emphasize && cell.tone === "success" && "text-success",
                    !cell.emphasize && "text-foreground",
                  )}
                >
                  {cell.value}
                </span>
              )}
            </dd>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
              {cell.subtext}
            </p>
          </div>
        ))}
      </dl>
    </section>
  );
}
