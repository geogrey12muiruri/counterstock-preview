import Link from "next/link";
import type { OverviewSnapshot } from "@/server/overview/overview-dashboard-query";
import { formatQty } from "@/lib/ui/format";

type SnapshotRow = {
  label: string;
  value: number;
  href: string;
};

type OverviewSnapshotSectionProps = {
  snapshot: OverviewSnapshot;
  canManageStore: boolean;
};

export function OverviewSnapshotSection({
  snapshot,
  canManageStore,
}: OverviewSnapshotSectionProps) {
  const rows: SnapshotRow[] = [
    {
      label: "Products (enabled here)",
      value: snapshot.enabledProducts,
      href: "/workspace/products",
    },
    {
      label: "Categories",
      value: snapshot.categories,
      href: "/workspace/categories",
    },
    {
      label: "Warehouses",
      value: snapshot.warehouses,
      href: "/workspace/warehouses",
    },
    {
      label: "Inventory balances",
      value: snapshot.inventoryBalances,
      href: "/workspace/inventory",
    },
    {
      label: "Sales orders",
      value: snapshot.salesOrders,
      href: "/workspace/orders",
    },
    {
      label: "Purchase orders",
      value: snapshot.purchaseOrders,
      href: "/workspace/purchasing",
    },
    {
      label: "Transfers",
      value: snapshot.transfers,
      href: "/workspace/transfers",
    },
    {
      label: "Suppliers",
      value: snapshot.suppliers,
      href: "/workspace/suppliers",
    },
    {
      label: "Customers",
      value: snapshot.customers,
      href: "/workspace/customers",
    },
    {
      label: "Team members",
      value: snapshot.teamMembers,
      href: "/workspace/team",
    },
  ];

  return (
    <section className="space-y-3" aria-labelledby="overview-snapshot-heading">
      <div className="flex items-center gap-3 border-b border-border pb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
          Store
        </span>
        <h2
          id="overview-snapshot-heading"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          Snapshot
        </h2>
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-3 xl:grid-cols-2">
        {rows.map((row) => (
          <div
            key={row.label}
            className="bg-surface px-3 py-3 transition hover:bg-surface-hover"
          >
            <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {row.label}
            </dt>
            <dd className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold tabular-nums text-foreground">
                {formatQty(row.value)}
              </span>
              <Link
                href={row.href}
                className="text-[11px] text-primary hover:text-foreground"
              >
                Open
              </Link>
            </dd>
          </div>
        ))}
        {canManageStore ? (
          <div className="bg-surface px-3 py-3">
            <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Store settings
            </dt>
            <dd className="mt-1">
              <Link
                href="/workspace/settings"
                className="text-[11px] text-primary hover:text-foreground"
              >
                Open settings
              </Link>
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
