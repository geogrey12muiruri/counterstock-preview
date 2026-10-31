"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { StatusBadge } from "@/components/shared/StatusBadge";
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
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import type { PurchaseOrderDetail } from "@/server/purchasing/purchase-order-queries";

type Props = {
  order: PurchaseOrderDetail;
  canWritePurchasing: boolean;
  canWriteStock: boolean;
};

type ConfirmKind = "order" | "receive" | "cancel";

function MetaItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm text-foreground">{children}</dd>
    </div>
  );
}

function lifecycleHint(status: PurchaseOrderDetail["status"]): string {
  switch (status) {
    case "DRAFT":
      return "Draft — editable. Marking ordered does not increase inventory.";
    case "ORDERED":
      return "Ordered — awaiting receipt. Receiving increases on-hand at the warehouse.";
    case "PARTIALLY_RECEIVED":
      return "Partially received — remaining quantities can still be received.";
    case "RECEIVED":
      return "Received — all ordered quantities are in inventory. Operationally complete.";
    case "CANCELLED":
      return "Cancelled — historical record. Already-received stock stays in inventory.";
    default:
      return "";
  }
}

export function PurchaseOrderDetailView({
  order,
  canWritePurchasing,
  canWriteStock,
}: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [receiveNotes, setReceiveNotes] = useState("");
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});
  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  useEffect(() => {
    const init: Record<string, string> = {};
    for (const line of order.lines) {
      init[line.id] =
        line.quantityRemaining > 0 ? String(line.quantityRemaining) : "";
    }
    setReceiveQtys(init);
  }, [order.id, order.status, order.lines]);

  const canOrder = canWritePurchasing && order.status === "DRAFT";
  const canReceive =
    canWritePurchasing &&
    canWriteStock &&
    (order.status === "ORDERED" || order.status === "PARTIALLY_RECEIVED");
  const canCancel =
    canWritePurchasing &&
    (order.status === "DRAFT" ||
      order.status === "ORDERED" ||
      order.status === "PARTIALLY_RECEIVED");
  const hasActions = canOrder || canReceive || canCancel;

  const receiveLines = useMemo(
    () =>
      order.lines
        .map((line) => ({
          purchaseOrderLineId: line.id,
          quantityReceived: Number(receiveQtys[line.id] ?? "0"),
          remaining: line.quantityRemaining,
        }))
        .filter((l) => l.quantityReceived > 0),
    [order.lines, receiveQtys],
  );

  async function postAction(path: string, body?: object) {
    setError(null);
    setConfirmFailure(null);
    setPending(true);
    try {
      const init: RequestInit = { method: "POST" };
      if (body) {
        init.headers = { "Content-Type": "application/json" };
        init.body = JSON.stringify(body);
      }
      const res = await fetch(path, init);
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Action failed.";
        if (confirmKind) setConfirmFailure(msg);
        else setError(msg);
        return;
      }
      setConfirmKind(null);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  function runConfirmedAction() {
    if (confirmKind === "order") {
      void postAction(`/api/purchasing/${order.id}/order`);
      return;
    }
    if (confirmKind === "receive") {
      void postAction(`/api/purchasing/${order.id}/receive`, {
        ...(receiveNotes.trim() ? { notes: receiveNotes.trim() } : {}),
        lines: receiveLines.map((l) => ({
          purchaseOrderLineId: l.purchaseOrderLineId,
          quantityReceived: l.quantityReceived,
        })),
      });
      return;
    }
    if (confirmKind === "cancel") {
      void postAction(`/api/purchasing/${order.id}/cancel`, {
        ...(cancelReason.trim() ? { reason: cancelReason.trim() } : {}),
      });
    }
  }

  const receiveQtySummary = receiveLines
    .map((l) => {
      const line = order.lines.find((x) => x.id === l.purchaseOrderLineId);
      return line
        ? `${line.skuCode} × ${formatQty(l.quantityReceived)}`
        : null;
    })
    .filter(Boolean)
    .join(", ");

  const confirmCopy: Record<
    ConfirmKind,
    {
      title: string;
      description: string;
      confirmLabel: string;
      destructive?: boolean;
    }
  > = {
    order: {
      title: "Mark this purchase order as ordered?",
      description:
        "This records the PO as ordered with the supplier. Inventory will not increase until you receive quantities into the warehouse.",
      confirmLabel: "Mark ordered",
    },
    receive: {
      title: "Receive stock against this PO?",
      description: receiveQtySummary
        ? `Receiving will increase on-hand stock at ${order.warehouseName} for: ${receiveQtySummary}.`
        : `Receiving will increase on-hand stock at ${order.warehouseName} for the quantities entered.`,
      confirmLabel: "Receive",
    },
    cancel: {
      title: "Cancel this purchase order?",
      description:
        order.status === "DRAFT"
          ? "This will cancel the draft purchase order. No stock has been received yet."
          : "This will cancel the purchase order. Quantities already received stay in inventory; remaining lines cannot be received.",
      confirmLabel: "Cancel PO",
      destructive: true,
    },
  };

  return (
    <PageScaffold
      header={
        <PageHeader
          title={`Purchase order · ${order.supplierName}`}
          description={`Receive into ${order.warehouseName} · Created by ${order.createdByName}`}
          actions={
            <Link href="/workspace/purchasing" className={BTN_GHOST}>
              Back to purchasing
            </Link>
          }
        />
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          <StatusBadge status={order.status} />
          <p className="text-xs text-muted-foreground">
            {lifecycleHint(order.status)}
          </p>
        </div>

        {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}

        {hasActions ? (
          <section
            className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between"
            aria-label="Purchase order actions"
          >
            <div className="flex flex-wrap items-end gap-2">
              {canOrder ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={pending}
                  onClick={() => {
                    setConfirmFailure(null);
                    setConfirmKind("order");
                  }}
                >
                  Mark ordered
                </button>
              ) : null}
              {canReceive ? (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <label className={FIELD_LABEL} htmlFor="po-receive-notes">
                      Receive notes
                    </label>
                    <input
                      id="po-receive-notes"
                      className={FIELD_INPUT}
                      value={receiveNotes}
                      disabled={pending}
                      onChange={(e) => setReceiveNotes(e.target.value)}
                      placeholder="Optional"
                    />
                  </div>
                  <button
                    type="button"
                    className={BTN_PRIMARY}
                    disabled={pending || receiveLines.length === 0}
                    onClick={() => {
                      setConfirmFailure(null);
                      setConfirmKind("receive");
                    }}
                  >
                    Receive into warehouse
                  </button>
                </div>
              ) : null}
            </div>
            {canCancel ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <label className={FIELD_LABEL} htmlFor="po-cancel-reason">
                    Cancel reason
                  </label>
                  <input
                    id="po-cancel-reason"
                    className={FIELD_INPUT}
                    value={cancelReason}
                    disabled={pending}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <button
                  type="button"
                  className={BTN_DANGER}
                  disabled={pending}
                  onClick={() => {
                    setConfirmFailure(null);
                    setConfirmKind("cancel");
                  }}
                >
                  Cancel PO
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        {canReceive === false &&
        canWritePurchasing &&
        (order.status === "ORDERED" ||
          order.status === "PARTIALLY_RECEIVED") &&
        !canWriteStock ? (
          <p className="text-xs text-muted-foreground">
            Receiving needs stock write permission.
          </p>
        ) : null}

        <section className="space-y-3">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
              Context
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Purchase order details
            </h2>
          </div>
          <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <MetaItem label="Supplier">{order.supplierName}</MetaItem>
            <MetaItem label="Receiving warehouse">
              {order.warehouseName}
            </MetaItem>
            <MetaItem label="Ordered total">
              <span className="text-base font-semibold tabular-nums">
                {formatMoney(order.orderedTotal)}
              </span>
            </MetaItem>
            <MetaItem label="Notes">{order.notes ?? "—"}</MetaItem>
          </dl>
          {order.status === "CANCELLED" && order.cancelReason ? (
            <p className="text-sm text-muted-foreground">
              Cancel reason: {order.cancelReason}
              {order.cancelledByName ? ` · ${order.cancelledByName}` : ""}
            </p>
          ) : null}
        </section>

        <section className="space-y-3 border-t border-border pt-6">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
              {canReceive ? "Receiving" : "Lines"}
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Purchase lines
            </h2>
            <p className="text-xs text-muted-foreground">
              {canReceive
                ? "Ordered · received · remaining · receive now. Receiving increases inventory at the warehouse."
                : "SKU · ordered quantity · unit cost · line total."}
            </p>
          </div>
          <div className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}>
            <table className={`${DATA_TABLE} min-w-[52rem]`}>
              <thead>
                <tr>
                  <th className={DATA_TH}>SKU</th>
                  <th className={DATA_TH}>Product</th>
                  <th className={DATA_TH_NUMERIC}>Ordered</th>
                  <th className={DATA_TH_NUMERIC}>Received</th>
                  <th className={DATA_TH_NUMERIC}>Remaining</th>
                  <th className={DATA_TH_NUMERIC}>Unit cost</th>
                  <th className={DATA_TH_NUMERIC}>Line total</th>
                  {canReceive ? (
                    <th className={DATA_TH_NUMERIC}>Receive now</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {order.lines.map((line) => (
                  <tr key={line.id}>
                    <td className={`${DATA_TD} font-mono text-xs`}>
                      {line.skuCode}
                    </td>
                    <td className={DATA_TD}>{line.productName}</td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatQty(line.quantityOrdered)}
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatQty(line.quantityReceived)}
                    </td>
                    <td className={`${DATA_TD_NUMERIC} font-medium`}>
                      {formatQty(line.quantityRemaining)}
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatMoney(line.unitCost)}
                    </td>
                    <td className={`${DATA_TD_NUMERIC} font-medium`}>
                      {formatMoney(line.lineTotal)}
                    </td>
                    {canReceive ? (
                      <td className={DATA_TD_NUMERIC}>
                        <input
                          className={`${FIELD_INPUT} ml-auto w-24 text-right`}
                          type="number"
                          min={0}
                          max={line.quantityRemaining}
                          step={1}
                          value={receiveQtys[line.id] ?? ""}
                          disabled={pending || line.quantityRemaining <= 0}
                          onChange={(e) =>
                            setReceiveQtys((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                          aria-label={`Receive qty for ${line.skuCode}`}
                        />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {order.receipts.length > 0 ? (
          <section className="space-y-3 border-t border-border pt-6">
            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                History
              </span>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Receipt history
              </h2>
            </div>
            <div
              className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}
            >
              <table className={`${DATA_TABLE} min-w-[36rem]`}>
                <thead>
                  <tr>
                    <th className={DATA_TH}>When</th>
                    <th className={DATA_TH}>By</th>
                    <th className={DATA_TH}>Lines</th>
                    <th className={DATA_TH}>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {order.receipts.map((r) => (
                    <tr key={r.id}>
                      <td className={DATA_TD}>
                        {formatTimestamp(r.receivedAt)}
                      </td>
                      <td className={DATA_TD}>{r.receivedByName}</td>
                      <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                        {r.lines
                          .map(
                            (l) =>
                              `${l.skuCode} × ${formatQty(l.quantityReceived)}`,
                          )
                          .join(", ")}
                      </td>
                      <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                        {r.notes ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>

      {confirmKind ? (
        <ConfirmDialog
          open
          title={confirmCopy[confirmKind].title}
          description={confirmCopy[confirmKind].description}
          confirmLabel={confirmCopy[confirmKind].confirmLabel}
          cancelLabel="Back"
          destructive={confirmCopy[confirmKind].destructive ?? false}
          pending={pending}
          failure={confirmFailure}
          onCancel={() => {
            if (pending) return;
            setConfirmKind(null);
            setConfirmFailure(null);
          }}
          onConfirm={runConfirmedAction}
        />
      ) : null}
    </PageScaffold>
  );
}
