"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { SkuCombobox, type SkuOption } from "@/components/shared/SkuCombobox";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { pageCountFor, type TablePageSize } from "@/lib/ui/table-pagination";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  DATA_ROW_ACTIONS,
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
import type { OrderListItem } from "@/server/orders/order-queries";

type WarehouseOpt = { id: string; name: string };
type CustomerOpt = { id: string; name: string };
/** Non-stocked SKUs carry no availability and are always listed. */
type SkuOpt = { id: string; code: string; name: string; stocked: boolean };
/** warehouseId → skuId → available qty (on hand − reserved) */
type WarehouseStockMap = Record<string, Record<string, number>>;
type LineDraft = { skuId: string; quantity: string; unitPrice: string };

type Props = {
  storeId: string;
  initialItems: OrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  statusFilter?: string | undefined;
  warehouses: WarehouseOpt[];
  customers: CustomerOpt[];
  skus: SkuOpt[];
  /** Available stock by warehouse, for product picker scoping. */
  stockByWarehouse: WarehouseStockMap;
  canWrite: boolean;
};

export function OrderWorkspace({
  storeId,
  initialItems,
  total,
  page,
  pageSize,
  statusFilter,
  warehouses,
  customers,
  skus,
  stockByWarehouse,
  canWrite,
}: Props) {
  const router = useRouter();
  const [panelOpen, setPanelOpen] = useState(false);
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([
    { skuId: "", quantity: "1", unitPrice: "0" },
  ]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const skusAtWarehouse = useMemo(() => {
    const stock = stockByWarehouse[warehouseId] ?? {};
    return skus
      .map((s): SkuOption => {
        const base = { id: s.id, code: s.code, name: s.name };
        return s.stocked ? { ...base, available: stock[s.id] ?? 0 } : base;
      })
      .filter((s) => s.available === undefined || s.available > 0);
  }, [skus, stockByWarehouse, warehouseId]);

  function onWarehouseChange(nextId: string) {
    setWarehouseId(nextId);
    // Lines are warehouse-scoped — clear SKUs when location changes.
    setLines((prev) =>
      prev.map((line) => ({ ...line, skuId: "", unitPrice: "0" })),
    );
  }

  /** Prefill unitPrice from StoreSkuSellPrice; missing price keeps manual entry. */
  async function applyResolvedPrice(idx: number, skuId: string) {
    if (!skuId || !storeId) {
      setLines((prev) =>
        prev.map((l, i) => (i === idx ? { ...l, skuId, unitPrice: "0" } : l)),
      );
      return;
    }

    setLines((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, skuId } : l)),
    );

    try {
      const res = await fetch(
        `/api/pricing?storeId=${encodeURIComponent(storeId)}&skuId=${encodeURIComponent(skuId)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { unitPrice?: number | null };
      if (data.unitPrice == null) return;
      setLines((prev) =>
        prev.map((l, i) =>
          i === idx && l.skuId === skuId
            ? { ...l, unitPrice: String(data.unitPrice) }
            : l,
        ),
      );
    } catch {
      // Keep manual workflow if resolve fails.
    }
  }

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
    router.push(`/workspace/orders?${params.toString()}`);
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
        ...(customerId ? { customerId } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines: lines
          .filter((l) => l.skuId)
          .map((l) => ({
            skuId: l.skuId,
            quantity: Number(l.quantity),
            unitPrice: Number(l.unitPrice),
          })),
      };
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        result?: { orderId: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Could not create order.");
        return;
      }
      setPanelOpen(false);
      setMessage("Draft order created.");
      router.push(`/workspace/orders/${data.result!.orderId}`);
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
          title="Orders"
          description="Review sales orders, reserve stock, and track fulfilment."
          actions={
            canWrite ? (
              <button
                type="button"
                className={`${BTN_PRIMARY} min-h-11 sm:min-h-9`}
                onClick={() => {
                  setError(null);
                  setPanelOpen(true);
                }}
                disabled={warehouses.length === 0 || skus.length === 0}
              >
                New order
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
            Add an active warehouse before creating orders.
          </FlashMessage>
        ) : null}

        <div
          className="flex flex-wrap items-end justify-between gap-3 border-y border-border py-3"
          role="search"
        >
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex w-full max-w-xs flex-col gap-1.5 sm:w-auto">
              <span className={FIELD_LABEL}>Order status</span>
              <select
                id="order-status"
                className={`${FIELD_INPUT} min-h-11 sm:min-h-9`}
                value={statusFilter ?? ""}
                onChange={(e) =>
                  pushFilters({
                    status: e.target.value || undefined,
                    page: "1",
                  })
                }
              >
                <option value="">All statuses</option>
                <option value="DRAFT">Draft</option>
                <option value="CONFIRMED">Confirmed</option>
                <option value="FULFILLED">Fulfilled</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </label>
            <p className="pb-2 text-xs text-muted-foreground">
              Confirm reserves stock · Fulfill issues on-hand
            </p>
          </div>
          <p className="pb-2 text-xs tabular-nums text-muted-foreground">
            {total} {total === 1 ? "order" : "orders"}
          </p>
        </div>

        <ul className="divide-y divide-border border-y border-border md:hidden">
          {initialItems.length === 0 ? (
            <li className="py-2">
              <EmptyState
                title={
                  statusFilter ? "No orders match this status" : "No orders yet"
                }
                description={
                  statusFilter
                    ? "Clear the status filter or create a new draft order."
                    : "Create a draft sales order, then confirm to reserve stock."
                }
              />
            </li>
          ) : (
            initialItems.map((row) => (
              <li key={row.id} className="min-w-0 py-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-foreground">
                      {row.channel === "POS" && row.receiptNumber
                        ? row.receiptNumber
                        : "Counter order"}
                    </p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {row.channel === "POS" ? "POS sale" : "Sales order"} ·{" "}
                      {row.warehouseName}
                    </p>
                  </div>
                  <StatusBadge status={row.status} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <dt className={FIELD_LABEL}>Customer</dt>
                    <dd className="mt-0.5 truncate text-sm text-foreground">
                      {row.customerName ?? "Walk-in"}
                    </dd>
                  </div>
                  <div className="min-w-0 text-right">
                    <dt className={FIELD_LABEL}>Total</dt>
                    <dd className="mt-0.5 truncate text-sm font-medium tabular-nums text-foreground">
                      {formatMoney(
                        row.channel === "POS" ? row.grandTotal : row.subtotal,
                      )}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className={FIELD_LABEL}>Lines</dt>
                    <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                      {formatQty(row.lineCount)}
                    </dd>
                  </div>
                  <div className="min-w-0 text-right">
                    <dt className={FIELD_LABEL}>Created</dt>
                    <dd className="mt-0.5 truncate text-xs text-muted-foreground">
                      {formatTimestamp(row.createdAt)}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 flex justify-end">
                  <Link
                    href={`/workspace/orders/${row.id}`}
                    className={`${BTN_GHOST} min-h-11`}
                    aria-label={`Open order for ${row.customerName ?? "walk-in customer"}`}
                  >
                    Open order
                  </Link>
                </div>
              </li>
            ))
          )}
        </ul>

        <div className={`${DATA_TABLE_WRAP} hidden rounded-sm border border-border md:block`}>
          <table className={`${DATA_TABLE} min-w-[48rem]`}>
            <thead>
              <tr>
                <th className={DATA_TH}>Warehouse</th>
                <th className={DATA_TH}>Customer</th>
                <th className={DATA_TH}>Channel</th>
                <th className={DATA_TH}>Status</th>
                <th className={DATA_TH_NUMERIC}>Lines</th>
                <th className={DATA_TH_NUMERIC}>Subtotal</th>
                <th className={DATA_TH}>Created</th>
                <th className={`${DATA_TH} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialItems.length === 0 ? (
                <tr>
                  <td className={DATA_TD} colSpan={8}>
                    <EmptyState
                      title={
                        statusFilter
                          ? "No orders match this status"
                          : "No orders yet"
                      }
                      description={
                        statusFilter
                          ? "Clear the status filter or create a new draft order."
                          : "Create a draft sales order, then confirm to reserve stock."
                      }
                    />
                  </td>
                </tr>
              ) : (
                initialItems.map((row) => (
                  <tr key={row.id}>
                    <td className={DATA_TD}>
                      <span className="font-medium text-foreground">
                        {row.warehouseName}
                      </span>
                    </td>
                    <td className={DATA_TD}>
                      {row.customerName ?? (
                        <span className={DATA_TD_MUTED}>Walk-in</span>
                      )}
                    </td>
                    <td className={DATA_TD}>
                      {row.channel === "POS" ? (
                        <span className="text-xs font-medium uppercase tracking-wide text-foreground">
                          POS
                          {row.receiptNumber ? (
                            <span className={`${DATA_TD_MUTED} ml-1 normal-case`}>
                              {row.receiptNumber}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span className={DATA_TD_MUTED}>Counter</span>
                      )}
                    </td>
                    <td className={DATA_TD}>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatQty(row.lineCount)}
                    </td>
                    <td className={`${DATA_TD_NUMERIC} font-medium`}>
                      {formatMoney(
                        row.channel === "POS" ? row.grandTotal : row.subtotal,
                      )}
                    </td>
                    <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                      {formatTimestamp(row.createdAt)}
                    </td>
                    <td className={`${DATA_TD} text-right`}>
                      <div className={DATA_ROW_ACTIONS}>
                        <Link
                          href={`/workspace/orders/${row.id}`}
                          className={BTN_GHOST}
                        >
                          Open
                        </Link>
                      </div>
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
          noun="orders"
        />

        <FormSidePanel
          open={panelOpen}
          title="New sales order"
          description="Pick the fulfillment warehouse first. Lines list stocked products with available stock there (on hand minus reserved) and non-stocked products."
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
                form="order-create-form"
                className={BTN_PRIMARY}
                disabled={pending || skusAtWarehouse.length === 0}
              >
                {pending ? "Creating…" : "Create draft"}
              </button>
            </>
          }
        >
          <form
            id="order-create-form"
            onSubmit={onCreate}
            className="space-y-3"
          >
            <div className="space-y-1">
              <label className={FIELD_LABEL} htmlFor="order-wh">
                Warehouse
              </label>
              <select
                id="order-wh"
                className={FIELD_INPUT}
                value={warehouseId}
                onChange={(e) => onWarehouseChange(e.target.value)}
                required
                disabled={pending}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                All lines ship from this location.{" "}
                {skusAtWarehouse.length} product
                {skusAtWarehouse.length === 1 ? "" : "s"} available to sell.
              </p>
            </div>
            <div className="space-y-1">
              <label className={FIELD_LABEL} htmlFor="order-cust">
                Customer (optional)
              </label>
              <select
                id="order-cust"
                className={FIELD_INPUT}
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                disabled={pending}
              >
                <option value="">Walk-in</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className={FIELD_LABEL} htmlFor="order-notes">
                Notes
              </label>
              <textarea
                id="order-notes"
                className={FIELD_INPUT}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                disabled={pending}
              />
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className={FIELD_LABEL}>Lines</p>
              <p className="text-xs text-muted-foreground">
                Creating a draft does not reserve or issue stock.
              </p>
              {skusAtWarehouse.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No products available to sell at this warehouse. Receive or
                  transfer stock in, then try again.
                </p>
              ) : null}
              <div className="hidden gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1fr)_5rem_6rem_auto]">
                <span>Product / SKU</span>
                <span>Qty</span>
                <span>Unit price</span>
                <span className="sr-only">Actions</span>
              </div>
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_auto]"
                >
                  <SkuCombobox
                    options={skusAtWarehouse}
                    value={line.skuId}
                    excludeIds={lines.map((l) => l.skuId)}
                    disabled={pending || skusAtWarehouse.length === 0}
                    required
                    inStockOnly
                    placeholder="Search in-stock product or SKU…"
                    onChange={(skuId) => {
                      void applyResolvedPrice(idx, skuId);
                    }}
                  />
                  <input
                    className={FIELD_INPUT}
                    type="number"
                    min={1}
                    step={1}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, quantity: e.target.value } : l,
                        ),
                      )
                    }
                    disabled={pending}
                    aria-label="Quantity"
                  />
                  <input
                    className={FIELD_INPUT}
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitPrice: e.target.value } : l,
                        ),
                      )
                    }
                    disabled={pending}
                    aria-label="Unit price"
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
                disabled={pending || skusAtWarehouse.length === 0}
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { skuId: "", quantity: "1", unitPrice: "0" },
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
      </div>
    </PageScaffold>
  );
}
