"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { PageIntro } from "@/components/layout/PageIntro";
import { WorkspacePage } from "@/components/layout/WorkspacePage";
import { PlusIcon } from "@/components/overview/OverviewIcons";
import { ProductImportExport } from "@/components/catalogue/ProductImportExport";
import { ProductFilters } from "@/components/catalogue/ProductFilters";
import { ProductListTable } from "@/components/catalogue/ProductListTable";
import { ProductFormPanel } from "@/components/catalogue/ProductFormPanel";
import { useProductTableState } from "@/components/catalogue/useProductTableState";
import type {
  CategoryOption,
  ProductRow,
} from "@/components/catalogue/product-types";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { BRAND_ACTION } from "@/lib/ui/data-surface-styles";
import { TABLE_PAGE_SIZE_OPTIONS } from "@/lib/ui/table-pagination";
import { cn } from "@/lib/utils";

type ProductTableProps = {
  storeId: string;
  storeName: string;
  initialProducts: ProductRow[];
  categories: CategoryOption[];
  canWrite: boolean;
  showAll: boolean;
};

/**
 * Products page orchestration (Wave 1.3).
 * Catalogue management — not physical stock.
 */
export function ProductTable({
  storeId,
  storeName,
  initialProducts,
  categories,
  canWrite,
  showAll,
}: ProductTableProps) {
  const state = useProductTableState({
    storeId,
    initialProducts,
    showAll,
  });

  const [lifecycleConfirm, setLifecycleConfirm] = useState<{
    productId: string;
    action: "archive" | "discontinue";
  } | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  function onLifecycle(productId: string, action: string) {
    if (action === "archive" || action === "discontinue") {
      setConfirmFailure(null);
      setLifecycleConfirm({ productId, action });
      return;
    }
    void state.onLifecycle(productId, action);
  }

  async function runLifecycleConfirm() {
    if (!lifecycleConfirm) return;
    const result = await state.onLifecycle(
      lifecycleConfirm.productId,
      lifecycleConfirm.action,
    );
    if (result.ok) {
      setLifecycleConfirm(null);
      setConfirmFailure(null);
      return;
    }
    setConfirmFailure(result.error);
  }

  const activeCount = state.statusCounts.active ?? 0;
  const draftCount = state.statusCounts.draft ?? 0;
  const scopeLabel = showAll ? "in the catalogue" : `enabled at ${storeName}`;
  const statusSummary =
    state.totalCount === 0
      ? showAll
        ? "The catalogue has no products yet."
        : `No products are enabled at ${storeName} yet.`
      : [
          `${state.totalCount} ${state.totalCount === 1 ? "product" : "products"} ${scopeLabel}`,
          `${activeCount} active`,
          ...(draftCount > 0 ? [`${draftCount} in draft`] : []),
        ].join(" · ");

  return (
    <WorkspacePage>
      <div className="space-y-1">
        <PageIntro
          title="Products"
          description="What you can sell or stock at this store. Enablement lives here — on-hand quantities live in Inventory."
          actions={
            <>
              <ProductImportExport
                storeId={storeId}
                showAll={showAll}
                canWrite={canWrite}
                onImportComplete={state.onImportComplete}
              />
              {canWrite ? (
                <button
                  type="button"
                  className={BRAND_ACTION}
                  onClick={state.openCreate}
                >
                  <PlusIcon className="size-4" />
                  Add product
                </button>
              ) : null}
            </>
          }
        />
        <p className="text-sm text-muted-foreground">{statusSummary}</p>
      </div>

      {(state.error && state.mode === "idle") || state.message ? (
        <div className="space-y-2">
          {state.error && state.mode === "idle" ? (
            <FlashMessage tone="danger">{state.error}</FlashMessage>
          ) : null}
          {state.message ? (
            <FlashMessage tone="success">{state.message}</FlashMessage>
          ) : null}
        </div>
      ) : null}

      <section
        id="products-table"
        aria-labelledby="products-heading"
        className="@container scroll-mt-6 space-y-0"
      >
        <div className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="products-heading" className="sr-only">
            Product catalogue
          </h2>
          <div
            role="group"
            aria-label="Catalogue scope"
            className="flex items-center gap-5"
          >
            {[
              { all: false, label: "This store" },
              { all: true, label: "All catalogue" },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={showAll === option.all}
                onClick={() => {
                  if (showAll !== option.all) state.toggleShowAll();
                }}
                className={cn(
                  "min-h-9 border-b-2 px-0.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  showAll === option.all
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-xs tabular-nums text-muted-foreground">
            {state.filteredTotal === state.totalCount
              ? `${state.totalCount} listed`
              : `${state.filteredTotal} of ${state.totalCount}`}
          </p>
        </div>

        {state.totalCount > 0 ? (
          <ProductFilters
            query={state.query}
            statusFilter={state.statusFilter}
            statusCounts={state.statusCounts}
            totalCount={state.totalCount}
            categories={categories}
            listFilters={state.listFilters}
            onQueryChange={state.setQueryAndResetPage}
            onStatusFilterChange={state.setStatusFilterAndResetPage}
            onListFiltersChange={state.setListFiltersAndResetPage}
          />
        ) : null}

        <ProductListTable
          pageItems={state.pageItems}
          totalCount={state.totalCount}
          showAll={showAll}
          canWrite={canWrite}
          editingId={state.editingId}
          busyId={state.busyId}
          onEdit={state.openEdit}
          onLifecycle={onLifecycle}
          {...(canWrite ? { onCreate: state.openCreate } : {})}
        />

        {state.filteredTotal > TABLE_PAGE_SIZE_OPTIONS[0] ? (
          <TablePaginationBar
            className="mt-0 border-t border-border/70 py-3"
            total={state.totalCount}
            filteredTotal={state.filteredTotal}
            pageIndex={state.pageIndex}
            pageCount={state.pageCount}
            pageSize={state.pageSize}
            from={state.from}
            to={state.to}
            noun="products"
            onPageChange={state.setPageIndex}
            onPageSizeChange={state.setPageSizeAndReset}
          />
        ) : null}
      </section>

      <ProductFormPanel
        mode={state.mode}
        canWrite={canWrite}
        draft={state.draft}
        setDraft={state.setDraft}
        categories={categories}
        editing={state.editing}
        pending={state.pending}
        error={state.error}
        onClose={state.closePanel}
        onCreate={(e) => void state.onCreate(e)}
        onSaveEdit={(e) => void state.onSaveEdit(e)}
      />

      {lifecycleConfirm?.action === "archive" ? (
        <ConfirmDialog
          open
          title="Archive this product?"
          description="This will archive the product and hide it from active catalogue pickers. You can manage archived products via filters."
          confirmLabel="Archive"
          cancelLabel="Back"
          destructive
          pending={state.busyId === lifecycleConfirm.productId}
          failure={confirmFailure}
          onCancel={() => {
            if (state.busyId) return;
            setLifecycleConfirm(null);
            setConfirmFailure(null);
          }}
          onConfirm={() => void runLifecycleConfirm()}
        />
      ) : null}
      {lifecycleConfirm?.action === "discontinue" ? (
        <ConfirmDialog
          open
          title="Discontinue this product?"
          description="This will mark the product discontinued. It will no longer be available for normal selling/purchasing workflows."
          confirmLabel="Discontinue"
          cancelLabel="Back"
          destructive
          pending={state.busyId === lifecycleConfirm.productId}
          failure={confirmFailure}
          onCancel={() => {
            if (state.busyId) return;
            setLifecycleConfirm(null);
            setConfirmFailure(null);
          }}
          onConfirm={() => void runLifecycleConfirm()}
        />
      ) : null}
    </WorkspacePage>
  );
}
