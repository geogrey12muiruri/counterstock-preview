"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { InventoryImportPanel } from "@/components/inventory/InventoryImportPanel";
import { InventoryFilterBar } from "@/components/inventory/InventoryFilterBar";
import { InventoryHealthSummary } from "@/components/inventory/InventoryHealthSummary";
import { InventoryProductsView } from "@/components/inventory/InventoryProductsView";
import { InventoryLocationsView } from "@/components/inventory/InventoryLocationsView";
import { InventoryStockOpPanel } from "@/components/inventory/InventoryStockOpPanel";
import {
  activeWarehouses,
  defaultWarehouseForProductOp,
  inventoryRowFromProduct,
  productStockOpMode,
} from "@/components/inventory/resolve-product-stock-op";
import { BarcodeCameraScanner } from "@/components/scanning/BarcodeCameraScanner";
import {
  pageCountFor,
  type TablePageSize,
} from "@/lib/ui/table-pagination";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  FIELD_INPUT,
  FIELD_LABEL,
  FOCUS_RING,
} from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";
import { productListFiltersActive } from "@/lib/catalogue/product-list-filters";
import type {
  InventoryCategoryOption,
  InventoryLocationMetrics,
  InventoryProductMetrics,
  InventoryRow,
  InventoryStockOpMode,
  InventoryTableFilters,
  InventoryView,
  InventoryWarehouseOption,
  ProductInventorySummary,
} from "@/components/inventory/inventory-types";

export type { InventoryRow, ProductInventorySummary };

type InventoryTableProps = {
  storeId: string;
  view: InventoryView;
  initialItems: InventoryRow[];
  productItems: ProductInventorySummary[];
  total: number;
  page: number;
  pageSize: number;
  warehouses: InventoryWarehouseOption[];
  categories: InventoryCategoryOption[];
  canWrite: boolean;
  locationMetrics: InventoryLocationMetrics;
  productMetrics: InventoryProductMetrics;
  filters: InventoryTableFilters;
  /** Open the import panel on first paint (e.g. onboarding deep link). */
  initialImportOpen?: boolean;
};

/**
 * Inventory page orchestration (Wave 1.1).
 * Semantics live in the server query layer (Wave 0); this composes views.
 */
export function InventoryTable({
  storeId,
  view,
  initialItems,
  productItems,
  total,
  page,
  pageSize,
  warehouses,
  categories,
  canWrite,
  locationMetrics,
  productMetrics,
  filters,
  initialImportOpen = false,
}: InventoryTableProps) {
  const router = useRouter();
  const [opMode, setOpMode] = useState<InventoryStockOpMode | "idle">("idle");
  const [opTarget, setOpTarget] = useState<InventoryRow | null>(null);
  const [opWarehouseEditable, setOpWarehouseEditable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(initialImportOpen);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanDraft, setScanDraft] = useState("");
  const [scanPending, setScanPending] = useState(false);

  const writableWarehouses = activeWarehouses(warehouses);

  function clearFeedback() {
    setError(null);
    setMessage(null);
  }

  function openOp(
    op: InventoryStockOpMode,
    row: InventoryRow,
    opts?: { warehouseEditable?: boolean },
  ) {
    setOpTarget(row);
    setOpMode(op);
    setOpWarehouseEditable(Boolean(opts?.warehouseEditable));
    clearFeedback();
  }

  function openProductOp(product: ProductInventorySummary) {
    const warehouse = defaultWarehouseForProductOp(warehouses);
    if (!warehouse) {
      setError("No active warehouse available for stock changes.");
      setMessage(null);
      return;
    }
    const mode = productStockOpMode(product);
    openOp(mode, inventoryRowFromProduct(product, warehouse, mode), {
      warehouseEditable: writableWarehouses.length > 1,
    });
  }

  function viewProductWarehouses(product: ProductInventorySummary) {
    pushFilters({
      view: "locations",
      q: product.skuCode,
      page: "1",
      includeZero: "1",
    });
  }

  async function identifyBarcode(raw: string) {
    const value = raw.trim();
    if (!value || scanPending) return;
    setScanPending(true);
    clearFeedback();
    try {
      const sp = new URLSearchParams({
        storeId,
        value,
        purpose: "inventory",
      });
      const res = await fetch(`/api/catalogue/barcodes/resolve?${sp}`);
      const data = (await res.json()) as {
        item?: {
          skuId: string;
          skuCode: string;
          productName: string;
        };
        error?: string;
      };
      if (!res.ok || !data.item) {
        setError(data.error ?? "Unknown barcode.");
        return;
      }
      setScanDraft("");
      setCameraOpen(false);

      const match =
        initialItems.find((r) => r.skuId === data.item!.skuId) ??
        (filters.warehouseId
          ? initialItems.find(
              (r) =>
                r.skuId === data.item!.skuId &&
                r.warehouseId === filters.warehouseId,
            )
          : undefined);

      if (match && canWrite) {
        openOp("receive", match);
        setMessage(
          `Identified ${data.item.productName}. Enter the quantity to receive — scan does not assume qty 1.`,
        );
        return;
      }

      pushFilters({
        view: "locations",
        q: data.item.skuCode,
        page: "1",
        includeZero: "1",
      });
      setMessage(
        `Identified ${data.item.productName} (${data.item.skuCode}). Use Receive on the row and confirm quantity.`,
      );
    } finally {
      setScanPending(false);
    }
  }

  function closeOp() {
    setOpMode("idle");
    setOpTarget(null);
    setOpWarehouseEditable(false);
  }

  function pushFilters(next: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged = {
      view,
      warehouseId: filters.warehouseId,
      q: filters.q,
      includeZero: filters.includeZero ? "1" : undefined,
      lowStock: filters.lowStock ? "1" : undefined,
      categoryId: filters.categoryId,
      belowReorder: filters.belowReorder ? "1" : undefined,
      noOpening: filters.noOpening ? "1" : undefined,
      noPrice: filters.noPrice ? "1" : undefined,
      page: String(page),
      pageSize: String(pageSize),
      ...next,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v != null && v !== "") params.set(k, v);
    }
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/workspace/inventory?${qs}` : "/workspace/inventory");
    });
  }

  function setView(next: InventoryView) {
    pushFilters({
      view: next,
      page: "1",
      ...(next === "products"
        ? { lowStock: undefined, includeZero: undefined }
        : {
            categoryId: undefined,
            belowReorder: undefined,
            noOpening: undefined,
            noPrice: undefined,
            includeZero: undefined,
          }),
    });
  }

  const warehouseLabel = filters.warehouseId
    ? (warehouses.find((w) => w.id === filters.warehouseId)?.name ??
      "Selected warehouse")
    : "All warehouses";

  const listSummary =
    total === 0
      ? view === "products"
        ? "No products"
        : "No warehouse stock rows"
      : view === "products"
        ? `${total} product${total === 1 ? "" : "s"}${filters.q ? ` · “${filters.q}”` : ""}`
        : filters.includeZero
          ? `${total} warehouse row${total === 1 ? "" : "s"} (including empty)${filters.q ? ` · “${filters.q}”` : ""}`
          : `${total} warehouse row${total === 1 ? "" : "s"} with stock${filters.q ? ` · “${filters.q}”` : ""}`;

  const hasActiveFilters =
    Boolean(filters.q) ||
    Boolean(filters.warehouseId) ||
    filters.lowStock ||
    productListFiltersActive(filters) ||
    (view === "locations" && !filters.includeZero);

  const opPanelKey =
    opMode !== "idle" && opTarget
      ? `${opMode}:${opTarget.warehouseId}:${opTarget.skuId}`
      : "idle";

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Inventory"
          description={`What is on hand at ${warehouseLabel}. Set opening or receive from the row.`}
          actions={
            canWrite ? (
              <button
                type="button"
                className={BTN_GHOST}
                onClick={() => setImportOpen(true)}
              >
                Import spreadsheet
              </button>
            ) : undefined
          }
        />
      }
    >
      <div className="space-y-4">
        <InventoryImportPanel
          storeId={storeId}
          warehouses={warehouses}
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onComplete={(summary) => {
            setMessage(summary);
            setImportOpen(false);
            router.refresh();
          }}
        />

        {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}
        {message ? <FlashMessage tone="success">{message}</FlashMessage> : null}

        <div
          className="flex flex-col gap-2 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between"
          role="tablist"
          aria-label="Inventory unit of view"
        >
          <div className="inline-flex rounded-sm border border-border bg-surface p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={view === "products"}
              className={cn(
                FOCUS_RING,
                "rounded-sm px-3 py-1.5 text-xs font-medium transition",
                view === "products"
                  ? "bg-surface-selected text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setView("products")}
            >
              By product
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "locations"}
              className={cn(
                FOCUS_RING,
                "rounded-sm px-3 py-1.5 text-xs font-medium transition",
                view === "locations"
                  ? "bg-surface-selected text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setView("locations")}
            >
              By warehouse
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            {view === "products"
              ? "Set opening or receive from the product row"
              : "Set opening or receive from each warehouse row"}
          </p>
        </div>

        <InventoryFilterBar
          view={view}
          warehouses={warehouses}
          categories={categories}
          filters={filters}
          listSummary={listSummary}
          onPushFilters={pushFilters}
        />

        {view === "products" ? (
          <InventoryProductsView
            items={productItems}
            hasActiveFilters={hasActiveFilters}
            canWrite={canWrite}
            canOpenStockOp={writableWarehouses.length > 0}
            onOpenStockOp={openProductOp}
            onViewWarehouses={viewProductWarehouses}
          />
        ) : (
          <InventoryLocationsView
            items={initialItems}
            warehouses={warehouses}
            canWrite={canWrite}
            includeZero={filters.includeZero}
            lowStockOnly={filters.lowStock}
            hasActiveFilters={hasActiveFilters}
            onOpenOp={openOp}
          />
        )}

        <TablePaginationBar
          total={total}
          filteredTotal={total}
          pageIndex={page - 1}
          pageCount={pageCountFor(total, pageSize)}
          pageSize={pageSize as TablePageSize}
          from={total === 0 ? 0 : (page - 1) * pageSize}
          to={Math.min(total, page * pageSize)}
          onPageChange={(p) => pushFilters({ page: String(p + 1) })}
          onPageSizeChange={(s) =>
            pushFilters({ pageSize: String(s), page: "1" })
          }
          noun={view === "products" ? "products" : "rows"}
        />

        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer list-none text-sm font-medium text-muted-foreground transition hover:text-foreground [&::-webkit-details-marker]:hidden">
            Stock health &amp; barcode receive
          </summary>
          <div className="mt-3 space-y-3">
            <InventoryHealthSummary
              view={view}
              warehouseLabel={warehouseLabel}
              locationMetrics={locationMetrics}
              productMetrics={productMetrics}
            />
            {canWrite ? (
              <div className="flex flex-wrap items-end gap-2 border border-border bg-surface px-3 py-2">
                <label className="flex min-w-[14rem] flex-1 flex-col gap-1">
                  <span className={FIELD_LABEL}>Identify for receive</span>
                  <input
                    className={FIELD_INPUT}
                    value={scanDraft}
                    disabled={scanPending}
                    placeholder="Scan or type barcode"
                    autoComplete="off"
                    onChange={(e) => setScanDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void identifyBarcode(scanDraft);
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={scanPending || !scanDraft.trim()}
                  onClick={() => void identifyBarcode(scanDraft)}
                >
                  Find
                </button>
                <button
                  type="button"
                  className={BTN_GHOST}
                  disabled={scanPending}
                  onClick={() => setCameraOpen(true)}
                >
                  Camera
                </button>
              </div>
            ) : null}
          </div>
        </details>

        <InventoryStockOpPanel
          key={opPanelKey}
          mode={opMode}
          target={opTarget}
          warehouses={warehouses}
          warehouseEditable={opWarehouseEditable}
          onClose={closeOp}
          onSuccess={(msg) => {
            setError(null);
            setMessage(msg);
          }}
          onError={(msg) => {
            setMessage(null);
            setError(msg);
          }}
        />

        <BarcodeCameraScanner
          open={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onDetected={(value) => {
            void identifyBarcode(value);
          }}
        />
      </div>
    </PageScaffold>
  );
}
