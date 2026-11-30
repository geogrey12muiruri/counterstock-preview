"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";
import { adjustmentReasonLabel } from "@/lib/validations/inventory";
import {
  pageCountFor,
  type TablePageSize,
} from "@/lib/ui/table-pagination";
import {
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
import { trackingLabel } from "@/components/catalogue/product-types";
import type { ProductHubDetail } from "@/server/catalogue/product-hub-query";
import { statusLabel, statusSemantic } from "@/lib/ui/status";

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

function StatusText({ status, label }: { status: string; label?: string }) {
  const tone = statusSemantic(status);
  const toneClass = {
    neutral: "text-muted-foreground",
    info: "text-info",
    warning: "text-warning",
    success: "text-success",
    danger: "text-danger",
  }[tone];

  return (
    <span className={`font-medium ${toneClass}`}>
      {label ?? statusLabel(status)}
    </span>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm font-medium text-foreground">{children}</dd>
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

  const needsPrice =
    Boolean(product.skuId) &&
    pricing.canWrite &&
    pricing.unitPrice == null;

  const metaParts = [
    skuLabel,
    product.categoryName,
    product.unitLabel
      ? `${product.quantityMode === "measured" ? "Measured" : "Discrete"} · ${product.unitLabel}`
      : null,
  ].filter(Boolean);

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

  const storeLabel = activeConfig
    ? activeConfig.enabled
      ? "Enabled"
      : "Disabled"
    : "Not configured";

  const availableLabel =
    !canReadStock || !inventory
      ? !canReadStock
        ? "—"
        : product.skuId
          ? "None yet"
          : "No SKU"
      : inventory.totalAvailable <= 0
        ? "Out of stock"
        : formatQty(inventory.totalAvailable);

  const priceLabel =
    !product.skuId
      ? "—"
      : !pricing.canRead
        ? "—"
        : pricing.unitPrice != null
          ? `KES ${formatMoney(pricing.unitPrice)}`
          : "Not set";

  return (
    <PageScaffold
      header={
        <PageHeader
          title={title}
          description={metaParts.join(" · ")}
          actions={
            <div className="flex flex-wrap items-center gap-3">
              {needsPrice ? (
                <a href="#hub-sell-price" className={BTN_PRIMARY}>
                  Set sell price
                </a>
              ) : (
                <Link href="/workspace/till" className={BTN_PRIMARY}>
                  Open till
                </Link>
              )}
              <Link
                href="/workspace/products"
                className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                All products
              </Link>
            </div>
          }
        />
      }
    >
      <div className="flex flex-col gap-6">
        {/* One summary strip — status, stock, price */}
        <dl className="grid grid-cols-2 gap-4 border-b border-border pb-4 sm:grid-cols-4">
          <Fact label="Lifecycle">
            <StatusText status={product.status} />
          </Fact>
          <Fact label="This store">
            {storeLabel}
            {!product.isSellable ? (
              <span className="mt-0.5 block text-xs font-normal text-warning">
                Not sellable
              </span>
            ) : null}
          </Fact>
          <Fact label="Available">
            <span
              className={
                inventory != null && inventory.totalAvailable <= 0
                  ? "text-danger"
                  : undefined
              }
            >
              {availableLabel}
            </span>
            {inventory && inventory.totalAvailable > 0 ? (
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                {formatQty(inventory.totalOnHand)} on hand
                {inventory.totalReserved > 0
                  ? ` · ${formatQty(inventory.totalReserved)} reserved`
                  : ""}
              </span>
            ) : null}
          </Fact>
          <Fact label="Sell price">
            <span id="hub-sell-price">{priceLabel}</span>
            {product.skuId && pricing.canWrite ? (
              <details className="mt-1">
                <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground [&::-webkit-details-marker]:hidden">
                  {pricing.unitPrice != null ? "Change" : "Set price"}
                </summary>
                <form className="mt-2 space-y-2" onSubmit={savePrice}>
                  <label className={FIELD_LABEL} htmlFor="hub-unit-price">
                    Price (KES)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="hub-unit-price"
                      className={`${FIELD_INPUT} min-w-0 flex-1`}
                      type="number"
                      min={0.0001}
                      step="0.0001"
                      inputMode="decimal"
                      value={priceDraft}
                      onChange={(e) => setPriceDraft(e.target.value)}
                      disabled={pricePending}
                      required
                    />
                    <button
                      type="submit"
                      className={BTN_PRIMARY}
                      disabled={pricePending}
                    >
                      {pricePending ? "Saving…" : "Save"}
                    </button>
                  </div>
                  {pricing.unitPrice != null ? (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground"
                      disabled={pricePending}
                      onClick={() => void clearPrice()}
                    >
                      Clear
                    </button>
                  ) : null}
                </form>
              </details>
            ) : null}
            {priceMessage ? (
              <FlashMessage tone="success">{priceMessage}</FlashMessage>
            ) : null}
            {priceError ? (
              <FlashMessage tone="danger">{priceError}</FlashMessage>
            ) : null}
          </Fact>
        </dl>

        {/* One primary surface: where stock lives */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                Stock by warehouse
              </h2>
              <p className="text-xs text-muted-foreground">
                On-hand truth for this product at the active store.
              </p>
            </div>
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
              {!canReadStock
                ? "No stock read access for this store."
                : "Warehouse quantities appear when stock is readable for this store."}
            </p>
          ) : (
            <div
              className={`${DATA_TABLE_WRAP} -mx-4 overflow-x-auto border-y border-border sm:mx-0 sm:rounded-sm sm:border`}
            >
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
                          <StatusText status={row.stockStatus} />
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

        {/* Everything else tucked away */}
        <details className="group border-t border-border pt-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
            <span>Barcodes, setup & history</span>
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              Show
            </span>
            <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">
              Hide
            </span>
          </summary>

          <div className="mt-4 space-y-6">
            {product.skuId ? (
              <ProductBarcodePanel
                productId={product.id}
                storeId={activeStoreId}
                canWrite={canWriteCatalogue}
              />
            ) : null}

            <div className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-border">
              <div className="sm:pr-5">
                <h3 className="mb-2 text-sm font-semibold text-foreground">
                  This store
                </h3>
                {activeConfig ? (
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <Fact label="Sales">
                      {activeConfig.salesEnabled ? "On" : "Off"}
                    </Fact>
                    <Fact label="Purchasing">
                      {activeConfig.purchasingEnabled ? "On" : "Off"}
                    </Fact>
                    <Fact label="Reorder point">
                      {activeConfig.reorderPoint != null
                        ? formatQty(activeConfig.reorderPoint)
                        : "—"}
                    </Fact>
                    <Fact label="Reorder qty">
                      {activeConfig.reorderQuantity != null
                        ? formatQty(activeConfig.reorderQuantity)
                        : "—"}
                    </Fact>
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Enable this product from the Products list for this store.
                  </p>
                )}
              </div>
              <div className="sm:pl-5">
                <h3 className="mb-2 text-sm font-semibold text-foreground">
                  Catalogue
                </h3>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <Fact label="Type">
                    <span className="capitalize">
                      {product.type.replaceAll("_", " ")}
                    </span>
                  </Fact>
                  <Fact label="Tracking">
                    {trackingLabel(product.trackingPolicy)}
                  </Fact>
                  <Fact label="Sellable">
                    {product.isSellable ? "Yes" : "No"}
                  </Fact>
                  <Fact label="Purchasable">
                    {product.isPurchasable ? "Yes" : "No"}
                  </Fact>
                </dl>
                {product.description?.trim() ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    {product.description}
                  </p>
                ) : null}
              </div>
            </div>

            {storeConfigs.length > 1 ? (
              <div>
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

            <div className="border-t border-border pt-4">
              <h3 className="mb-3 text-sm font-semibold text-foreground">
                Stock movements
                {movements ? (
                  <span className={`${DATA_TD_MUTED} ml-2 font-normal`}>
                    {movements.total}
                  </span>
                ) : null}
              </h3>
              {!movements ? (
                <p className="text-sm text-muted-foreground">
                  Movement history requires stock read access.
                </p>
              ) : (
                <div className="space-y-3">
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
                                <StatusText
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
                </div>
              )}
            </div>
          </div>
        </details>
      </div>
    </PageScaffold>
  );
}
