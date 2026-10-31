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
import {
  BRAND_ACTION,
  SEGMENTED,
  SEGMENTED_ITEM,
  SEGMENTED_ITEM_ACTIVE,
  SEGMENTED_ITEM_IDLE,
  SURFACE,
  SURFACE_COUNT,
  SURFACE_FOOTER,
  SURFACE_HEADER,
  SURFACE_TITLE,
} from "@/lib/ui/data-surface-styles";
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
  const status =
    state.totalCount === 0
      ? {
          tone: "amber" as const,
          text: showAll
            ? "The catalogue has no products yet."
            : `No products are enabled at ${storeName} yet.`,
        }
      : {
          tone: draftCount > 0 ? ("amber" as const) : ("teal" as const),
          text: [
            `${state.totalCount} ${state.totalCount === 1 ? "product" : "products"} ${scopeLabel}`,
            `${activeCount} active`,
            ...(draftCount > 0 ? [`${draftCount} in draft`] : []),
          ].join(" · "),
        };

  return (
    <WorkspacePage>
      <PageIntro
        title="Products"
        status={status}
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
        className={cn(SURFACE, "scroll-mt-6")}
      >
        <div className={SURFACE_HEADER}>
          <h2 id="products-heading" className={SURFACE_TITLE}>
            Catalogue
            <span className={SURFACE_COUNT}>
              {state.filteredTotal === state.totalCount
                ? state.totalCount
                : `${state.filteredTotal} of ${state.totalCount}`}
            </span>
          </h2>
          <div role="group" aria-label="Catalogue scope" className={SEGMENTED}>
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
                  SEGMENTED_ITEM,
                  showAll === option.all
                    ? SEGMENTED_ITEM_ACTIVE
                    : SEGMENTED_ITEM_IDLE,
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {state.totalCount > 0 ? (
          <ProductFilters
            query={state.query}
            statusFilter={state.statusFilter}
            statusCounts={state.statusCounts}
            totalCount={state.totalCount}
            onQueryChange={state.setQueryAndResetPage}
            onStatusFilterChange={state.setStatusFilterAndResetPage}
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
            className={cn(SURFACE_FOOTER, "mt-0")}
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
