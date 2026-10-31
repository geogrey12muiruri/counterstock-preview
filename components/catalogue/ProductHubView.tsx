"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";
import { adjustmentReasonLabel } from "@/lib/validations/inventory";
import {
  pageCountFor,
  type TablePageSize,
} from "@/lib/ui/table-pagination";
import {
  BTN_DANGER,
  BTN_GHOST,
  BTN_PRIMARY,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TD_NUMERIC,
  DATA_TH,
  DATA_TH_NUMERIC,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import { ProductBarcodePanel } from "@/components/catalogue/ProductBarcodePanel";
import type { ProductHubDetail } from "@/server/catalogue/product-hub-query";

type Props = {
  hub: ProductHubDetail;
};

function movementTypeLabel(type: string) {
  switch (type) {
    case "OPENING_STOCK":
      return "Opening";
    case "RECEIPT":
      return "Receipt";
    case "ADJUSTMENT":
      return "Adjustment";
    case "TRANSFER_OUT":
      return "Transfer out";
    case "TRANSFER_IN":
      return "Transfer in";
    case "SALE":
      return "Sale";
    default:
      return type;
  }
}

function Metric({
  label,
  children,
  emphasize,
}: {
  label: string;
  children: ReactNode;
  emphasize?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd
        className={
          emphasize
            ? "mt-1 text-xl font-semibold tabular-nums tracking-tight text-foreground sm:text-2xl"
            : "mt-1 text-base font-medium tabular-nums text-foreground"
        }
      >
        {children}
      </dd>
    </div>
  );
}

function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`border border-border bg-surface/25 p-4 sm:p-5 ${className}`}
    >
      {children}
    </div>
  );
}

function PanelTitle({
  title,
  hint,
}: {
  title: string;
  hint?: string;
}) {
  return (
    <div className="mb-4 space-y-0.5">
      <h2 className="text-sm font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      {hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function ProductHubView({ hub }: Props) {
  const router = useRouter();
  const {
    product,
    inventory,
    storeConfigs,
    movements,
    canReadStock,
    canWriteCatalogue,
    pricing,
    purchasing,
    activeStoreId,
  } = hub;
  const title = normalizeProductDisplayName(product.name);
  const skuLabel = product.skuCode ?? "No SKU";
  const activeConfig = storeConfigs.find((c) => c.isActiveStore) ?? null;

  const [priceDraft, setPriceDraft] = useState(
    pricing.unitPrice != null ? String(pricing.unitPrice) : "",
  );
  const [pricePending, setPricePending] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [priceMessage, setPriceMessage] = useState<string | null>(null);

  const locationCount = inventory?.warehouses.length ?? 0;
  const aggregateOutOfStock =
    inventory != null && inventory.totalAvailable <= 0;

  function pushMovements(patch: { page?: number; pageSize?: number }) {
    const params = new URLSearchParams();
    const page = patch.page ?? movements?.page ?? 1;
    const pageSize = patch.pageSize ?? movements?.pageSize ?? 10;
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    router.push(`/workspace/products/${product.id}?${params.toString()}`);
  }

  async function savePrice(e: FormEvent) {
    e.preventDefault();
    if (!product.skuId) return;
    setPriceError(null);
    setPriceMessage(null);
    setPricePending(true);
    try {
      const unitPrice = Number(priceDraft);
      const res = await fetch("/api/pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: activeStoreId,
          skuId: product.skuId,
          unitPrice,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPriceError(data.error ?? "Could not save price.");
        return;
      }
      setPriceMessage("Sell price saved for this store.");
      router.refresh();
    } finally {
      setPricePending(false);
    }
  }

  async function clearPrice() {
    if (!product.skuId) return;
    setPriceError(null);
    setPriceMessage(null);
    setPricePending(true);
    try {
      const res = await fetch(
        `/api/pricing?storeId=${encodeURIComponent(activeStoreId)}&skuId=${encodeURIComponent(product.skuId)}`,
        { method: "DELETE" },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPriceError(data.error ?? "Could not clear price.");
        return;
      }
      setPriceDraft("");
      setPriceMessage("Sell price cleared.");
      router.refresh();
    } finally {
      setPricePending(false);
    }
  }

  return (
    <PageScaffold
      header={
        <PageHeader
          title={title}
          description={[
            skuLabel,
            product.categoryName,
            product.brand,
            product.unitLabel
              ? `${product.quantityMode === "measured" ? "Measured" : "Discrete"} · ${product.unitLabel}`
              : product.quantityMode === "measured"
                ? "Measured"
                : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/workspace/till" className={BTN_GHOST}>
                Open till
              </Link>
              <Link href="/workspace/products" className={BTN_GHOST}>
                All products
              </Link>
            </div>
          }
        />
      }
    >
      <div className="flex flex-col gap-5 sm:gap-6">
        {/* Status row */}
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={product.status} />
          {activeConfig ? (
            <StatusBadge
              status={activeConfig.enabled ? "active" : "inactive"}
              label={
                activeConfig.enabled
                  ? "Enabled in store"
                  : "Disabled in store"
              }
            />
          ) : (
            <span className="text-xs text-muted-foreground">
              Not configured for this store
            </span>
          )}
          {product.isSellable ? null : (
            <span className="text-xs text-muted-foreground">Not sellable</span>
          )}
        </div>

        {/* Primary: price + stock — operator essentials */}
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
          <Panel className="lg:min-h-[14rem]">
            <PanelTitle
              title="Sell price"
              hint="Used by Till for this store. Does not rewrite past sales."
            />
            {!product.skuId ? (
              <p className="text-sm text-muted-foreground">
                Assign a SKU before setting a sell price.
              </p>
            ) : !pricing.canRead ? (
              <p className="text-sm text-muted-foreground">
                No pricing access for this store.
              </p>
            ) : (
              <div className="flex h-[calc(100%-2.5rem)] flex-col gap-4">
                <p className="text-3xl font-semibold tabular-nums tracking-tight text-foreground">
                  {pricing.unitPrice != null
                    ? `KES ${formatMoney(pricing.unitPrice)}`
                    : "Not set"}
                </p>
                {pricing.canWrite ? (
                  <form
                    className="mt-auto flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
                    onSubmit={savePrice}
                  >
                    <div className="min-w-0 flex-1 space-y-1 sm:max-w-[12rem]">
                      <label className={FIELD_LABEL} htmlFor="hub-unit-price">
                        New price (KES)
                      </label>
                      <input
                        id="hub-unit-price"
                        className={`${FIELD_INPUT} w-full`}
                        type="number"
                        min={0.0001}
                        step="0.0001"
                        inputMode="decimal"
                        value={priceDraft}
                        onChange={(e) => setPriceDraft(e.target.value)}
                        disabled={pricePending}
                        required
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        className={BTN_PRIMARY}
                        disabled={pricePending}
                      >
                        {pricePending ? "Saving…" : "Save"}
                      </button>
                      {pricing.unitPrice != null ? (
                        <button
                          type="button"
                          className={BTN_DANGER}
                          disabled={pricePending}
                          onClick={() => void clearPrice()}
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  </form>
                ) : null}
                {priceMessage ? (
                  <FlashMessage tone="success">{priceMessage}</FlashMessage>
                ) : null}
                {priceError ? (
                  <FlashMessage tone="danger">{priceError}</FlashMessage>
                ) : null}
              </div>
            )}
          </Panel>

          <Panel className="lg:min-h-[14rem]">
            <PanelTitle
              title="Stock at a glance"
              hint={
                locationCount > 0
                  ? `${locationCount} warehouse${locationCount === 1 ? "" : "s"} in this store`
                  : "Active store warehouses"
              }
            />
            {!canReadStock || !inventory ? (
              <p className="text-sm text-muted-foreground">
                {!canReadStock
                  ? "No stock read access for this store."
                  : product.skuId
                    ? "No stock recorded yet."
                    : "No SKU assigned."}
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    status={aggregateOutOfStock ? "zero" : "ok"}
                    label={aggregateOutOfStock ? "Out of stock" : "In stock"}
                  />
                </div>
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <Metric label="Available" emphasize>
                    {formatQty(inventory.totalAvailable)}
                  </Metric>
                  <Metric label="On hand">
                    {formatQty(inventory.totalOnHand)}
                  </Metric>
                  <Metric label="Reserved">
                    {formatQty(inventory.totalReserved)}
                  </Metric>
                </dl>
              </div>
            )}
          </Panel>
        </div>

        {/* Warehouse table */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              Warehouses
            </h2>
            {purchasing.canRead && product.skuId ? (
              <p className="text-xs text-muted-foreground">
                Last cost{" "}
                <span className="tabular-nums text-foreground">
                  {purchasing.lastReceivedUnitCost != null
                    ? `KES ${formatMoney(purchasing.lastReceivedUnitCost)}`
                    : "—"}
                </span>
                <span className="mx-1.5 text-border">·</span>
                Open POs{" "}
                <span className="tabular-nums text-foreground">
                  {formatQty(purchasing.openPurchaseOrderCount)}
                </span>
              </p>
            ) : null}
          </div>
          {!inventory ? (
            <p className="text-sm text-muted-foreground">
              Warehouse quantities appear when stock is readable for this store.
            </p>
          ) : (
            <div className={`${DATA_TABLE_WRAP} -mx-4 overflow-x-auto border-y border-border sm:mx-0 sm:rounded-sm sm:border`}>
              <table className={`${DATA_TABLE} min-w-[36rem]`}>
                <thead>
                  <tr>
                    <th className={DATA_TH}>Warehouse</th>
                    <th className={DATA_TH}>Status</th>
                    <th className={DATA_TH_NUMERIC}>Available</th>
                    <th className={DATA_TH_NUMERIC}>On hand</th>
                    <th className={DATA_TH_NUMERIC}>Reserved</th>
                    <th className={`${DATA_TH} text-right`}> </th>
                  </tr>
                </thead>
                <tbody>
                  {inventory.warehouses.length === 0 ? (
                    <tr>
                      <td className={DATA_TD} colSpan={6}>
                        <EmptyState
                          title="No stock locations"
                          description="Establish stock from Inventory when ready."
                        />
                      </td>
                    </tr>
                  ) : (
                    inventory.warehouses.map((row) => (
                      <tr key={row.balanceId}>
                        <td className={DATA_TD}>
                          <span className="font-medium text-foreground">
                            {row.warehouseName}
                          </span>
                        </td>
                        <td className={DATA_TD}>
                          <StatusBadge status={row.stockStatus} />
                        </td>
                        <td className={`${DATA_TD_NUMERIC} font-semibold`}>
                          {formatQty(row.quantityAvailable)}
                        </td>
                        <td className={DATA_TD_NUMERIC}>
                          {formatQty(row.quantityOnHand)}
                        </td>
                        <td className={DATA_TD_NUMERIC}>
                          {formatQty(row.quantityReserved)}
                        </td>
                        <td className={`${DATA_TD} text-right`}>
                          <Link
                            href={`/workspace/inventory/${row.balanceId}`}
                            className={BTN_GHOST}
                          >
                            History
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {product.skuId ? (
          <section className="space-y-3 border-t border-border pt-4">
            <ProductBarcodePanel
              productId={product.id}
              storeId={activeStoreId}
              canWrite={canWriteCatalogue}
            />
          </section>
        ) : null}

        {/* Secondary detail — collapsed by default on first paint for clarity */}
        <details className="group border-t border-border pt-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
            <span>Store setup & product details</span>
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              Show
            </span>
            <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">
              Hide
            </span>
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Panel>
              <PanelTitle title="This store" />
              {activeConfig ? (
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Sales</dt>
                    <dd>{activeConfig.salesEnabled ? "On" : "Off"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Purchasing</dt>
                    <dd>{activeConfig.purchasingEnabled ? "On" : "Off"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Reorder point
                    </dt>
                    <dd className="tabular-nums">
                      {activeConfig.reorderPoint != null
                        ? formatQty(activeConfig.reorderPoint)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Reorder qty
                    </dt>
                    <dd className="tabular-nums">
                      {activeConfig.reorderQuantity != null
                        ? formatQty(activeConfig.reorderQuantity)
                        : "—"}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Enable this product from the Products list for this store.
                </p>
              )}
            </Panel>
            <Panel>
              <PanelTitle title="Catalogue" />
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Type</dt>
                  <dd className="capitalize">
                    {product.type.replaceAll("_", " ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Tracking</dt>
                  <dd className="capitalize">{product.trackingPolicy}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Sellable</dt>
                  <dd>{product.isSellable ? "Yes" : "No"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Purchasable</dt>
                  <dd>{product.isPurchasable ? "Yes" : "No"}</dd>
                </div>
              </dl>
              {product.description?.trim() ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {product.description}
                </p>
              ) : null}
            </Panel>
          </div>
          {storeConfigs.length > 1 ? (
            <div className="mt-4">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                All stores ({storeConfigs.length})
              </p>
              <div
                className={`${DATA_TABLE_WRAP} overflow-x-auto rounded-sm border border-border`}
              >
                <table className={`${DATA_TABLE} min-w-[32rem]`}>
                  <thead>
                    <tr>
                      <th className={DATA_TH}>Store</th>
                      <th className={DATA_TH}>Enabled</th>
                      <th className={DATA_TH}>Sales</th>
                      <th className={DATA_TH}>Purchasing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {storeConfigs.map((cfg) => (
                      <tr key={cfg.storeId}>
                        <td className={DATA_TD}>
                          {cfg.storeName}
                          {cfg.isActiveStore ? (
                            <span className={`${DATA_TD_MUTED} ml-1`}>
                              (active)
                            </span>
                          ) : null}
                        </td>
                        <td className={DATA_TD}>
                          {cfg.enabled ? "Yes" : "No"}
                        </td>
                        <td className={DATA_TD}>
                          {cfg.salesEnabled ? "On" : "Off"}
                        </td>
                        <td className={DATA_TD}>
                          {cfg.purchasingEnabled ? "On" : "Off"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </details>

        <details className="group border-t border-border pt-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
            <span>
              Stock movements
              {movements ? (
                <span className={`${DATA_TD_MUTED} ml-2 font-normal`}>
                  {movements.total}
                </span>
              ) : null}
            </span>
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              Show
            </span>
            <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">
              Hide
            </span>
          </summary>
          <div className="mt-4 space-y-3">
            {!movements ? (
              <p className="text-sm text-muted-foreground">
                Movement history requires stock read access.
              </p>
            ) : (
              <>
                <div
                  className={`${DATA_TABLE_WRAP} -mx-4 overflow-x-auto border-y border-border sm:mx-0 sm:rounded-sm sm:border`}
                >
                  <table className={`${DATA_TABLE} min-w-[48rem]`}>
                    <thead>
                      <tr>
                        <th className={DATA_TH}>When</th>
                        <th className={DATA_TH}>Type</th>
                        <th className={DATA_TH}>Warehouse</th>
                        <th className={DATA_TH_NUMERIC}>Delta</th>
                        <th className={DATA_TH_NUMERIC}>Before → After</th>
                        <th className={DATA_TH}>Actor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.items.length === 0 ? (
                        <tr>
                          <td className={DATA_TD} colSpan={6}>
                            <EmptyState
                              title="No movements yet"
                              description="Inventory activity for this SKU will appear here."
                            />
                          </td>
                        </tr>
                      ) : (
                        movements.items.map((m) => (
                          <tr key={m.id}>
                            <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                              {formatTimestamp(m.createdAt)}
                            </td>
                            <td className={DATA_TD}>
                              <StatusBadge
                                status={m.movementType}
                                label={movementTypeLabel(m.movementType)}
                              />
                            </td>
                            <td className={DATA_TD}>{m.warehouseName}</td>
                            <td className={`${DATA_TD_NUMERIC} tabular-nums`}>
                              {m.quantityDelta > 0
                                ? `+${formatQty(m.quantityDelta)}`
                                : formatQty(m.quantityDelta)}
                            </td>
                            <td className={`${DATA_TD_NUMERIC} tabular-nums`}>
                              {formatQty(m.quantityBefore)} →{" "}
                              {formatQty(m.quantityAfter)}
                            </td>
                            <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                              {m.createdByName}
                              {m.reasonCode ? (
                                <span className="block text-xs">
                                  {adjustmentReasonLabel(m.reasonCode)}
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationBar
                  total={movements.total}
                  filteredTotal={movements.total}
                  pageIndex={movements.page - 1}
                  pageCount={pageCountFor(
                    movements.total,
                    movements.pageSize as TablePageSize,
                  )}
                  pageSize={movements.pageSize as TablePageSize}
                  from={
                    movements.total === 0
                      ? 0
                      : (movements.page - 1) * movements.pageSize
                  }
                  to={Math.min(
                    movements.total,
                    movements.page * movements.pageSize,
                  )}
                  noun="movements"
                  onPageChange={(p) => pushMovements({ page: p + 1 })}
                  onPageSizeChange={(s) =>
                    pushMovements({ page: 1, pageSize: s })
                  }
                />
              </>
            )}
          </div>
        </details>
      </div>
    </PageScaffold>
  );
}
