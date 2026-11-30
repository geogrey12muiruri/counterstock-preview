import { WorkspacePage } from "@/components/layout/WorkspacePage";
import {
  OverviewAttentionTable,
  OverviewMetricStrip,
  attentionSignalTotal,
  buildOverviewSignals,
} from "@/components/overview/OverviewAttentionSection";
import { OverviewHeading } from "@/components/overview/OverviewHeading";
import { OverviewInventorySection } from "@/components/overview/OverviewInventorySection";
import { OverviewSalesSection } from "@/components/overview/OverviewSalesSection";
import { getOverviewDashboard } from "@/server/overview/overview-dashboard-query";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function WorkspaceOverviewPage({
  searchParams,
}: PageProps) {
  const raw = await searchParams;
  const inventoryFilters = {
    ...(typeof raw.warehouseId === "string" && raw.warehouseId
      ? { warehouseId: raw.warehouseId }
      : {}),
    ...(typeof raw.q === "string" && raw.q ? { q: raw.q } : {}),
    includeZero: raw.includeZero !== "0",
    lowStock: raw.lowStock === "1",
  };
  const { user, store } = await requireWorkspaceContext();
  const dashboard = await getOverviewDashboard(
    user,
    {
      id: store.id,
      name: store.name,
      code: store.code,
    },
    inventoryFilters,
  );

  const access = {
    canReadStock: dashboard.canReadStock,
    canReadOrders: dashboard.canReadOrders,
    canReadPurchasing: dashboard.canReadPurchasing,
  };
  const signals = buildOverviewSignals(dashboard.domainCounts, access);
  const attentionCount = attentionSignalTotal(signals);
  const firstAlert = signals.find((s) => !s.informational && s.value > 0);

  const firstName = user.name?.trim().split(/\s+/)[0] || null;

  // Single till CTA: on Today's sales when that section shows; otherwise heading.
  const headingAction = firstAlert
    ? {
        label: `Review ${firstAlert.label.toLowerCase()}`,
        href: firstAlert.href,
      }
    : dashboard.salesPulse
      ? null
      : dashboard.canCheckout
        ? { label: "Open till", href: "/workspace/till" }
        : dashboard.canReadOrders
          ? { label: "View till", href: "/workspace/till" }
          : null;

  return (
    <WorkspacePage>
      <OverviewHeading
        firstName={firstName}
        storeName={dashboard.store.name}
        attentionCount={attentionCount}
        action={headingAction}
      />

      <OverviewMetricStrip signals={signals} />

      <OverviewAttentionTable items={dashboard.attentionItems} />

      {dashboard.salesPulse ? (
        <OverviewSalesSection
          pulse={dashboard.salesPulse}
          canCheckout={dashboard.canCheckout}
        />
      ) : null}

      {signals.length === 0 && !dashboard.salesPulse ? (
        <p className="border-y border-border py-4 text-sm text-muted-foreground">
          Your role does not include stock, sales or purchasing access for
          this store, so there is nothing to summarise here yet.
        </p>
      ) : null}

      <OverviewInventorySection
        rows={dashboard.inventorySituation}
        warehouses={dashboard.warehouses}
        canReadStock={dashboard.canReadStock}
        filters={dashboard.inventoryFilters}
      />
    </WorkspacePage>
  );
}
