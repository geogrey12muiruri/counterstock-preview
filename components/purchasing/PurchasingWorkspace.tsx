"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { SkuCombobox } from "@/components/shared/SkuCombobox";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { pageCountFor, type TablePageSize } from "@/lib/ui/table-pagination";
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
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import type { PurchaseOrderListItem } from "@/server/purchasing/purchase-order-queries";

type Opt = { id: string; name: string };
type SkuOpt = { id: string; code: string; name: string };
type LineDraft = {
  skuId: string;
  quantityOrdered: string;
  unitCost: string;
};

type Props = {
  initialItems: PurchaseOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  statusFilter?: string | undefined;
  warehouses: Opt[];
  suppliers: Opt[];
  skus: SkuOpt[];
  canWrite: boolean;
};

export function PurchasingWorkspace({
  initialItems,
  total,
  page,
  pageSize,
  statusFilter,
  warehouses,
  suppliers,
  skus,
  canWrite,
}: Props) {
  const router = useRouter();
  const [panelOpen, setPanelOpen] = useState(false);
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([
    { skuId: "", quantityOrdered: "1", unitCost: "0" },
  ]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function pushFilters(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const next = {
      status: statusFilter,
      page: String(page),
      pageSize: String(pageSize),
      ...patch,
    };
    for (const [k, v] of Object.entries(next)) {
      if (v) params.set(k, v);
    }
    router.push(`/workspace/purchasing?${params.toString()}`);
  }

  function closePanel() {
    if (pending) return;
    setPanelOpen(false);
    setError(null);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const payload = {
        warehouseId,
        supplierId,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines: lines
          .filter((l) => l.skuId)
          .map((l) => ({
            skuId: l.skuId,
            quantityOrdered: Number(l.quantityOrdered),
            unitCost: Number(l.unitCost),
          })),
      };
      const res = await fetch("/api/purchasing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        result?: { purchaseOrderId: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Could not create purchase order.");
        return;
      }
      setPanelOpen(false);
      setMessage("Draft purchase order created.");
      router.push(`/workspace/purchasing/${data.result!.purchaseOrderId}`);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const pages = pageCountFor(total, pageSize as TablePageSize);

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Purchasing"
          description="Purchase orders for this store. Draft → order (no stock change) → receive into one warehouse."
          actions={
            canWrite ? (
              <button
                type="button"
                className={BTN_PRIMARY}
                title={
                  warehouses.length === 0
                    ? "Add an active warehouse first"
                    : suppliers.length === 0
                      ? "Add an active supplier first"
                      : skus.length === 0
                        ? "No purchasable products enabled for this store"
                        : undefined
                }
                onClick={() => {
                  setError(null);
                  setPanelOpen(true);
                }}
                disabled={warehouses.length === 0}
              >
                New purchase order
              </button>
            ) : undefined
          }
        />
      }
    >
      <div className="space-y-5">
        {message ? (
          <FlashMessage tone="success">{message}</FlashMessage>
        ) : null}
        {warehouses.length === 0 ? (
          <FlashMessage tone="info">
            Add an active warehouse before creating purchase orders.
          </FlashMessage>
        ) : null}
        {suppliers.length === 0 ? (
          <FlashMessage tone="warning">
            This store has no active suppliers. Open{" "}
            <Link href="/workspace/suppliers" className="underline">
              Suppliers
            </Link>{" "}
            and add one, then create a purchase order.
          </FlashMessage>
        ) : null}
        {skus.length === 0 ? (
          <FlashMessage tone="info">
            No purchasable products are enabled for this store. Enable a product
            for purchasing under Products, then try again.
          </FlashMessage>
        ) : null}

        <div
          className="flex flex-wrap items-end gap-3 border-y border-border bg-surface/30 px-3 py-3"
          role="search"
        >
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="po-status">
              Status
            </label>
            <select
              id="po-status"
              className={FIELD_INPUT}
              value={statusFilter ?? ""}
              onChange={(e) =>
                pushFilters({
                  status: e.target.value || undefined,
                  page: "1",
                })
              }
            >
              <option value="">All</option>
              <option value="DRAFT">Draft</option>
              <option value="ORDERED">Ordered</option>
              <option value="PARTIALLY_RECEIVED">Partially received</option>
              <option value="RECEIVED">Received</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <p className="pb-2 text-xs text-muted-foreground">
            Ordering does not change stock · Receiving increases on-hand
          </p>
        </div>

        <div className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}>
          <table className={`${DATA_TABLE} min-w-[48rem]`}>
            <thead>
              <tr>
                <th className={DATA_TH}>Supplier</th>
                <th className={DATA_TH}>Warehouse</th>
                <th className={DATA_TH}>Status</th>
                <th className={DATA_TH_NUMERIC}>Lines</th>
                <th className={DATA_TH_NUMERIC}>Ordered total</th>
                <th className={DATA_TH}>Created</th>
                <th className={`${DATA_TH} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className={DATA_TD}>
                    <EmptyState
                      title={
                        statusFilter
                          ? "No purchase orders match this status"
                          : "No purchase orders yet"
                      }
                      description={
                        statusFilter
                          ? "Clear the status filter or create a new draft PO."
                          : "Create a draft PO, mark it ordered, then receive into the warehouse."
                      }
                    />
                  </td>
                </tr>
              ) : (
                initialItems.map((row) => (
                  <tr key={row.id}>
                    <td className={DATA_TD}>
                      <span className="font-medium text-foreground">
                        {row.supplierName}
                      </span>
                    </td>
                    <td className={DATA_TD}>{row.warehouseName}</td>
                    <td className={DATA_TD}>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatQty(row.lineCount)}
                    </td>
                    <td className={`${DATA_TD_NUMERIC} font-medium`}>
                      {formatMoney(row.orderedTotal)}
                    </td>
                    <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                      {formatTimestamp(row.createdAt)}
                    </td>
                    <td className={`${DATA_TD} text-right`}>
                      <Link
                        href={`/workspace/purchasing/${row.id}`}
                        className={BTN_GHOST}
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TablePaginationBar
          total={total}
          filteredTotal={total}
          pageIndex={page - 1}
          pageCount={pages}
          pageSize={pageSize as TablePageSize}
          from={total === 0 ? 0 : (page - 1) * pageSize}
          to={Math.min(total, page * pageSize)}
          onPageChange={(p) => pushFilters({ page: String(p + 1) })}
          onPageSizeChange={(s) =>
            pushFilters({ pageSize: String(s), page: "1" })
          }
          noun="purchase orders"
        />
      </div>

      <FormSidePanel
        open={canWrite && panelOpen}
        title="New purchase order"
        description="Draft only — ordering does not change stock. Receive later on the detail page."
        onClose={closePanel}
        closeDisabled={pending}
        footer={
          <>
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending}
              onClick={closePanel}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="po-create-form"
              className={BTN_PRIMARY}
              disabled={
                pending || suppliers.length === 0 || skus.length === 0
              }
            >
              {pending ? "Creating…" : "Create draft"}
            </button>
          </>
        }
      >
        <form id="po-create-form" onSubmit={onCreate} className="space-y-4">
          {suppliers.length === 0 ? (
            <FlashMessage tone="warning">
              Add an active supplier for this store before creating a PO.
            </FlashMessage>
          ) : null}
          {skus.length === 0 ? (
            <FlashMessage tone="warning">
              No purchasable SKUs are available for this store.
            </FlashMessage>
          ) : null}
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="po-supplier">
              Supplier
            </label>
            <select
              id="po-supplier"
              className={FIELD_INPUT}
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              disabled={pending || suppliers.length === 0}
              required
            >
              {suppliers.length === 0 ? (
                <option value="">No active suppliers</option>
              ) : null}
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="po-warehouse">
              Receiving warehouse
            </label>
            <select
              id="po-warehouse"
              className={FIELD_INPUT}
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              disabled={pending}
              required
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="po-notes">
              Notes
            </label>
            <input
              id="po-notes"
              className={FIELD_INPUT}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={pending}
            />
          </div>

          <div className="space-y-2">
            <p className={FIELD_LABEL}>Lines</p>
            <p className="text-xs text-muted-foreground">
              Draft only — ordering later does not change stock; receiving does.
            </p>
            <div className="hidden gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1fr)_5rem_6rem_auto]">
              <span>Product / SKU</span>
              <span>Qty</span>
              <span>Unit cost</span>
              <span className="sr-only">Actions</span>
            </div>
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_auto]"
              >
                <SkuCombobox
                  options={skus}
                  value={line.skuId}
                  excludeIds={lines.map((l) => l.skuId)}
                  disabled={pending || skus.length === 0}
                  required
                  placeholder="Search product or SKU…"
                  onChange={(skuId) =>
                    setLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, skuId } : l)),
                    )
                  }
                />
                <input
                  className={FIELD_INPUT}
                  type="number"
                  min={1}
                  step={1}
                  value={line.quantityOrdered}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === idx
                          ? { ...l, quantityOrdered: e.target.value }
                          : l,
                      ),
                    )
                  }
                  disabled={pending}
                  aria-label="Quantity ordered"
                />
                <input
                  className={FIELD_INPUT}
                  type="number"
                  min={0}
                  step="0.0001"
                  value={line.unitCost}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, unitCost: e.target.value } : l,
                      ),
                    )
                  }
                  disabled={pending}
                  aria-label="Unit cost"
                />
                <button
                  type="button"
                  className={BTN_GHOST}
                  disabled={pending || lines.length <= 1}
                  onClick={() =>
                    setLines((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending || skus.length === 0}
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { skuId: "", quantityOrdered: "1", unitCost: "0" },
                ])
              }
            >
              Add line
            </button>
          </div>

          {error ? (
            <FlashMessage tone="danger">{error}</FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>
    </PageScaffold>
  );
}
