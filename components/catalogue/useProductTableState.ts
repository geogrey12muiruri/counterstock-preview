"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  draftFromProduct,
  emptyProductDraft,
  type ProductDraft,
  type ProductFormMode,
  type ProductRow,
} from "@/components/catalogue/product-types";
import {
  emptyProductListFilters,
  matchesProductListFilters,
  type ProductListFilterFlags,
} from "@/lib/catalogue/product-list-filters";
import {
  slicePage,
  type TablePageSize,
} from "@/lib/ui/table-pagination";

type UseProductTableStateArgs = {
  storeId: string;
  initialProducts: ProductRow[];
  showAll: boolean;
};

/**
 * Filters, pagination, panel/draft state, and catalogue mutation orchestration.
 * Presentation stays in ProductFilters / ProductListTable / ProductFormPanel.
 */
export function useProductTableState({
  storeId,
  initialProducts,
  showAll,
}: UseProductTableStateArgs) {
  const router = useRouter();
  const [mode, setMode] = useState<ProductFormMode>("idle");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProductDraft>(emptyProductDraft);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [listFilters, setListFilters] = useState<ProductListFilterFlags>(
    emptyProductListFilters,
  );
  const [pageSize, setPageSize] = useState<TablePageSize>(10);
  const [pageIndex, setPageIndex] = useState(0);

  const editing = useMemo(
    () => initialProducts.find((p) => p.id === editingId) ?? null,
    [initialProducts, editingId],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of initialProducts) {
      counts[p.status] = (counts[p.status] ?? 0) + 1;
    }
    return counts;
  }, [initialProducts]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialProducts.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!matchesProductListFilters(p, listFilters)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.skuCode.toLowerCase().includes(q) ||
        (p.categoryName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [initialProducts, query, statusFilter, listFilters]);

  const { pageItems, pageCount, safePage, from, to } = slicePage(
    filteredProducts,
    pageIndex,
    pageSize,
  );

  useEffect(() => {
    if (pageIndex !== safePage) setPageIndex(safePage);
  }, [pageIndex, safePage]);

  function clearFeedback() {
    setError(null);
    setMessage(null);
  }

  function onImportComplete(report: {
    total: number;
    succeeded: number;
    failed: number;
  }) {
    setPageIndex(0);
    setQuery("");
    setStatusFilter("all");
    setMode("idle");
    setEditingId(null);
    if (report.succeeded > 0 && report.failed === 0) {
      setMessage(
        `Import finished — ${report.succeeded} product${report.succeeded === 1 ? "" : "s"} added.`,
      );
    } else if (report.succeeded > 0 && report.failed > 0) {
      setMessage(
        `Import partial — ${report.succeeded} added, ${report.failed} failed. Download failures from the import panel to fix and retry.`,
      );
    } else if (report.failed > 0) {
      setError(
        `Import failed for all ${report.failed} rows. Download failures from the import panel, fix SKUs/fields, and try again.`,
      );
    }
    requestAnimationFrame(() => {
      document.getElementById("products-table")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  function toggleShowAll() {
    const url = new URL(window.location.href);
    if (showAll) url.searchParams.delete("showAll");
    else url.searchParams.set("showAll", "1");
    router.push(url.pathname + url.search);
  }

  function closePanel() {
    if (pending) return;
    setMode("idle");
    setEditingId(null);
  }

  function openCreate() {
    setMode("create");
    setEditingId(null);
    setDraft(emptyProductDraft());
    clearFeedback();
  }

  function openEdit(p: ProductRow) {
    setMode("edit");
    setEditingId(p.id);
    setDraft(draftFromProduct(p));
    clearFeedback();
  }

  function setQueryAndResetPage(value: string) {
    setQuery(value);
    setPageIndex(0);
  }

  function setStatusFilterAndResetPage(value: string) {
    setStatusFilter(value);
    setPageIndex(0);
  }

  function setListFiltersAndResetPage(next: ProductListFilterFlags) {
    setListFilters(next);
    setPageIndex(0);
  }

  function setPageSizeAndReset(size: TablePageSize) {
    setPageSize(size);
    setPageIndex(0);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch("/api/catalogue/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          description: draft.description || undefined,
          brand: draft.brand.trim() || undefined,
          unitLabel: draft.unitLabel.trim() || undefined,
          quantityMode: draft.quantityMode,
          type: draft.type,
          categoryId: draft.categoryId || null,
          trackingPolicy: draft.trackingPolicy,
          isSellable: draft.isSellable,
          isPurchasable: draft.isPurchasable,
          skuCode: draft.skuCode || undefined,
          storeId,
          enableForStore: true,
          activate: draft.activateOnCreate,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        product?: { status?: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Could not create product.");
        return;
      }
      const activated = data.product?.status === "active";
      setMessage(
        activated
          ? "Product created and activated for this store. Set opening stock on Inventory when ready."
          : "Product created as draft and enabled for this store. Activate it before setting opening stock or selling.",
      );
      setMode("idle");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function onSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingId || !editing) return;
    clearFeedback();
    setPending(true);
    try {
      if (
        editing.status === "draft" ||
        editing.status === "active" ||
        editing.status === "inactive"
      ) {
        const res = await fetch(`/api/catalogue/products/${editingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storeId,
            name: draft.name,
            description: draft.description === "" ? null : draft.description,
            brand: draft.brand === "" ? null : draft.brand,
            unitLabel: draft.unitLabel === "" ? null : draft.unitLabel,
            quantityMode: draft.quantityMode,
            type: draft.type,
            categoryId: draft.categoryId || null,
            // G5: never send lot/serial (preserves legacy when omitted; allows clear→none).
            ...(draft.trackingPolicy === "none"
              ? { trackingPolicy: "none" as const }
              : {}),
            isSellable: draft.isSellable,
            isPurchasable: draft.isPurchasable,
          }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(data.error ?? "Could not update product.");
          return;
        }

        if (
          draft.skuCode &&
          draft.skuCode.toUpperCase() !== editing.skuCode &&
          (editing.status === "draft" || editing.status === "active")
        ) {
          const skuRes = await fetch(
            `/api/catalogue/products/${editingId}/sku`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ storeId, code: draft.skuCode }),
            },
          );
          const skuData = (await skuRes.json()) as { error?: string };
          if (!skuRes.ok) {
            setError(skuData.error ?? "Product saved but SKU change failed.");
            router.refresh();
            return;
          }
        }
      }

      if (editing.storeEnabled === null) {
        const en = await fetch(
          `/api/catalogue/products/${editingId}/store-configs`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              storeId,
              enabled: draft.enabled,
              salesEnabled: draft.salesEnabled,
              purchasingEnabled: draft.purchasingEnabled,
            }),
          },
        );
        const enData = (await en.json()) as { error?: string };
        if (!en.ok) {
          setError(enData.error ?? "Could not enable for store.");
          return;
        }
      } else {
        const cfg = await fetch(
          `/api/catalogue/products/${editingId}/store-configs`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              storeId,
              enabled: draft.enabled,
              salesEnabled: draft.salesEnabled,
              purchasingEnabled: draft.purchasingEnabled,
              reorderPoint:
                draft.reorderPoint === ""
                  ? null
                  : Number(draft.reorderPoint),
              reorderQuantity:
                draft.reorderQuantity === ""
                  ? null
                  : Number(draft.reorderQuantity),
            }),
          },
        );
        const cfgData = (await cfg.json()) as { error?: string };
        if (!cfg.ok) {
          setError(cfgData.error ?? "Could not update store configuration.");
          return;
        }
      }

      setMessage("Product saved.");
      setMode("idle");
      setEditingId(null);
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function onLifecycle(
    productId: string,
    action: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    clearFeedback();
    setBusyId(productId);
    try {
      const res = await fetch(
        `/api/catalogue/products/${productId}/lifecycle`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ storeId, action }),
        },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Lifecycle change failed.";
        setError(msg);
        return { ok: false, error: msg };
      }
      setMessage(`Product ${action}d.`);
      router.refresh();
      return { ok: true };
    } catch {
      const msg = "Network error.";
      setError(msg);
      return { ok: false, error: msg };
    } finally {
      setBusyId(null);
    }
  }

  return {
    mode,
    editingId,
    editing,
    draft,
    setDraft,
    error,
    message,
    pending,
    busyId,
    query,
    statusFilter,
    listFilters,
    pageSize,
    pageIndex: safePage,
    pageItems,
    pageCount,
    from,
    to,
    filteredTotal: filteredProducts.length,
    totalCount: initialProducts.length,
    statusCounts,
    onImportComplete,
    toggleShowAll,
    closePanel,
    openCreate,
    openEdit,
    setQueryAndResetPage,
    setStatusFilterAndResetPage,
    setListFiltersAndResetPage,
    setPageIndex,
    setPageSizeAndReset,
    onCreate,
    onSaveEdit,
    onLifecycle,
  };
}
