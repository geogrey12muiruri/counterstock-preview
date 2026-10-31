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
import { formatQty, formatTimestamp } from "@/lib/ui/format";
import type { TransferListItem } from "@/server/inventory/transfer-queries";

type WarehouseOpt = { id: string; name: string };
type SkuOpt = { id: string; code: string; name: string };

type LineDraft = { skuId: string; quantity: string };

type Props = {
  storeId: string;
  initialItems: TransferListItem[];
  total: number;
  page: number;
  pageSize: number;
  statusFilter?: string | undefined;
  warehouses: WarehouseOpt[];
  skus: SkuOpt[];
  canWrite: boolean;
};

export function TransferWorkspace({
  storeId,
  initialItems,
  total,
  page,
  pageSize,
  statusFilter,
  warehouses,
  skus,
  canWrite,
}: Props) {
  void storeId;
  const router = useRouter();
  const [panelOpen, setPanelOpen] = useState(false);
  const [fromWarehouseId, setFromWarehouseId] = useState(
    warehouses[0]?.id ?? "",
  );
  const [toWarehouseId, setToWarehouseId] = useState(
    warehouses[1]?.id ?? warehouses[0]?.id ?? "",
  );
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([
    { skuId: "", quantity: "1" },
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
    router.push(`/workspace/transfers?${params.toString()}`);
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
        fromWarehouseId,
        toWarehouseId,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines: lines
          .filter((l) => l.skuId)
          .map((l) => ({
            skuId: l.skuId,
            quantity: Number(l.quantity),
          })),
      };
      const res = await fetch("/api/inventory/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        result?: { transferId: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Could not create transfer.");
        return;
      }
      setPanelOpen(false);
      setMessage("Draft transfer created.");
      router.push(`/workspace/transfers/${data.result!.transferId}`);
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
          title="Transfers"
          description="Move stock between warehouses in this store. Draft → ship (source out) → receive (destination in)."
          actions={
            canWrite ? (
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={() => {
                  setError(null);
                  setPanelOpen(true);
                }}
                disabled={warehouses.length < 2 || skus.length === 0}
              >
                New transfer
              </button>
            ) : undefined
          }
        />
      }
    >
      <div className="space-y-5">
        {message ? <FlashMessage tone="success">{message}</FlashMessage> : null}
        {warehouses.length < 2 ? (
          <FlashMessage tone="info">
            Add at least two active warehouses before transferring stock.
          </FlashMessage>
        ) : null}

        <div
          className="flex flex-wrap items-end gap-3 border-y border-border bg-surface/30 px-3 py-3"
          role="search"
        >
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="xfer-status">
              Status
            </label>
            <select
              id="xfer-status"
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
              <option value="IN_TRANSIT">In transit</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <p className="pb-2 text-xs text-muted-foreground">
            Ship leaves source · Receive arrives at destination
          </p>
        </div>

        <div className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}>
          <table className={`${DATA_TABLE} min-w-[40rem]`}>
            <thead>
              <tr>
                <th className={DATA_TH}>From</th>
                <th className={DATA_TH}>To</th>
                <th className={DATA_TH}>Status</th>
                <th className={DATA_TH_NUMERIC}>Lines</th>
                <th className={DATA_TH}>Created</th>
                <th className={`${DATA_TH} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialItems.length === 0 ? (
                <tr>
                  <td className={DATA_TD} colSpan={6}>
                    <EmptyState
                      title={
                        statusFilter
                          ? "No transfers match this status"
                          : "No transfers yet"
                      }
                      description={
                        statusFilter
                          ? "Clear the status filter or create a new draft transfer."
                          : "Create a draft transfer between two warehouses, then ship and receive."
                      }
                    />
                  </td>
                </tr>
              ) : (
                initialItems.map((row) => (
                  <tr key={row.id}>
                    <td className={DATA_TD}>
                      <span className="font-medium text-foreground">
                        {row.fromWarehouseName}
                      </span>
                    </td>
                    <td className={DATA_TD}>
                      <span className="font-medium text-foreground">
                        {row.toWarehouseName}
                      </span>
                    </td>
                    <td className={DATA_TD}>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatQty(row.lineCount)}
                    </td>
                    <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                      {formatTimestamp(row.createdAt)}
                    </td>
                    <td className={`${DATA_TD} text-right`}>
                      <div className={DATA_ROW_ACTIONS}>
                        <Link
                          href={`/workspace/transfers/${row.id}`}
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
        noun="transfers"
      />

      <FormSidePanel
        open={panelOpen}
        title="New transfer"
        description="Create a draft. Ship deducts source; receive adds destination (opening required there)."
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
              form="xfer-create-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Saving…" : "Create draft"}
            </button>
          </>
        }
      >
        <form id="xfer-create-form" className="space-y-4" onSubmit={onCreate}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={FIELD_LABEL} htmlFor="xfer-from">
                From warehouse
              </label>
              <select
                id="xfer-from"
                className={FIELD_INPUT}
                value={fromWarehouseId}
                disabled={pending}
                onChange={(e) => setFromWarehouseId(e.target.value)}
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
              <label className={FIELD_LABEL} htmlFor="xfer-to">
                To warehouse
              </label>
              <select
                id="xfer-to"
                className={FIELD_INPUT}
                value={toWarehouseId}
                disabled={pending}
                onChange={(e) => setToWarehouseId(e.target.value)}
                required
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="xfer-notes">
              Notes
            </label>
            <input
              id="xfer-notes"
              className={FIELD_INPUT}
              value={notes}
              disabled={pending}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional"
            />
          </div>

          <div className="space-y-2">
            <p className={FIELD_LABEL}>Lines</p>
            <p className="text-xs text-muted-foreground">
              Draft only — ship later posts TRANSFER_OUT at source; receive posts
              TRANSFER_IN at destination.
            </p>
            <div className="hidden gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground sm:flex">
              <span className="min-w-[12rem] flex-1">Product / SKU</span>
              <span className="w-24">Qty</span>
              <span className="sr-only">Actions</span>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="flex flex-wrap items-end gap-2">
                <div className="min-w-[12rem] flex-1 space-y-1">
                  <label className={`${FIELD_LABEL} sm:sr-only`}>SKU</label>
                  <SkuCombobox
                    options={skus}
                    value={line.skuId}
                    excludeIds={lines.map((l) => l.skuId)}
                    disabled={pending}
                    required
                    placeholder="Search product or SKU…"
                    onChange={(skuId) => {
                      const next = [...lines];
                      next[idx] = { ...line, skuId };
                      setLines(next);
                    }}
                  />
                </div>
                <div className="w-24 space-y-1">
                  <label className={`${FIELD_LABEL} sm:sr-only`}>Qty</label>
                  <input
                    className={FIELD_INPUT}
                    type="number"
                    min={1}
                    step={1}
                    value={line.quantity}
                    disabled={pending}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, quantity: e.target.value };
                      setLines(next);
                    }}
                    required
                    aria-label="Quantity"
                  />
                </div>
                {lines.length > 1 ? (
                  <button
                    type="button"
                    className={BTN_GHOST}
                    disabled={pending}
                    onClick={() =>
                      setLines(lines.filter((_, i) => i !== idx))
                    }
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending || skus.length === 0}
              onClick={() =>
                setLines([
                  ...lines,
                  { skuId: "", quantity: "1" },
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