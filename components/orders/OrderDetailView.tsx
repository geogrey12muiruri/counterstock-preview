"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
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
  DATA_TD_NUMERIC,
  DATA_TH,
  DATA_TH_NUMERIC,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import { PosReceipt } from "@/components/pos/PosReceipt";
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import { paymentMethodLabel } from "@/lib/validations/pos";
import type { OrderDetail } from "@/server/orders/order-queries";

type Props = {
  order: OrderDetail;
  canWriteOrders: boolean;
  canWriteStock: boolean;
};

type ConfirmKind = "confirm" | "fulfill" | "cancel";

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
      <dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function lifecycleHint(status: OrderDetail["status"]): string {
  switch (status) {
    case "DRAFT":
      return "Draft — editing does not change stock. Confirm reserves available quantity.";
    case "CONFIRMED":
      return "Confirmed — stock is reserved. Fulfill issues on-hand and releases the reservation.";
    case "FULFILLED":
      return "Fulfilled — stock has been issued. This order is operationally complete.";
    case "CANCELLED":
      return "Cancelled — historical record. No further stock actions.";
    default:
      return "";
  }
}

export function OrderDetailView({
  order,
  canWriteOrders,
  canWriteStock,
}: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  const isPos = order.channel === "POS";
  const canConfirm =
    !isPos && canWriteOrders && canWriteStock && order.status === "DRAFT";
  const canFulfill =
    !isPos &&
    canWriteOrders &&
    canWriteStock &&
    order.status === "CONFIRMED";
  const canCancel =
    !isPos &&
    canWriteOrders &&
    (order.status === "DRAFT" ||
      (order.status === "CONFIRMED" && canWriteStock));
  const hasActions = canConfirm || canFulfill || canCancel;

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
    if (confirmKind === "confirm") {
      void postAction(`/api/orders/${order.id}/confirm`);
      return;
    }
    if (confirmKind === "fulfill") {
      void postAction(`/api/orders/${order.id}/fulfill`);
      return;
    }
    if (confirmKind === "cancel") {
      void postAction(`/api/orders/${order.id}/cancel`, {
        ...(cancelReason.trim() ? { reason: cancelReason.trim() } : {}),
      });
    }
  }

  const confirmCopy: Record<
    ConfirmKind,
    {
      title: string;
      description: string;
      confirmLabel: string;
      destructive?: boolean;
    }
  > = {
    confirm: {
      title: "Confirm this order?",
      description:
        "This will reserve available stock for each line at the fulfillment warehouse. On-hand quantity will not change until the order is fulfilled.",
      confirmLabel: "Confirm (reserve)",
    },
    fulfill: {
      title: "Fulfill this order?",
      description:
        "This will issue stock (reduce on-hand) for each line and release the reservation.",
      confirmLabel: "Fulfill (issue)",
    },
    cancel: {
      title: "Cancel this order?",
      description:
        order.status === "CONFIRMED"
          ? "This will cancel the order and release any reserved stock."
          : "This will cancel the draft order. No stock is reserved yet.",
      confirmLabel: "Cancel order",
      destructive: true,
    },
  };

  return (
    <PageScaffold
      header={
        <PageHeader
          title={
            isPos && order.receiptNumber
              ? `Sale ${order.receiptNumber}`
              : "Sales order"
          }
          description={`${order.customerName ?? "Walk-in"} · Created by ${order.createdByName}`}
          actions={
            <Link href="/workspace/orders" className={BTN_GHOST}>
              Back to orders
            </Link>
          }
        />
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          <StatusBadge status={order.status} />
          {isPos ? (
            <span className="rounded-sm border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
              POS
            </span>
          ) : (
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Counter order
            </span>
          )}
          <p className="text-xs text-muted-foreground">
            {isPos
              ? "POS till sale — fulfilled at checkout. Lifecycle actions are not available."
              : lifecycleHint(order.status)}
          </p>
        </div>

        {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}

        {hasActions ? (
          <section
            className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between"
            aria-label="Order actions"
          >
            <div className="flex flex-wrap items-end gap-2">
              {canConfirm ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={pending}
                  onClick={() => {
                    setConfirmFailure(null);
                    setConfirmKind("confirm");
                  }}
                >
                  Confirm (reserve)
                </button>
              ) : null}
              {canFulfill ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={pending}
                  onClick={() => {
                    setConfirmFailure(null);
                    setConfirmKind("fulfill");
                  }}
                >
                  Fulfill (issue)
                </button>
              ) : null}
            </div>
            {canCancel ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <label className={FIELD_LABEL} htmlFor="order-cancel-reason">
                    Cancel reason
                  </label>
                  <input
                    id="order-cancel-reason"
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
                  Cancel order
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        {order.status === "DRAFT" && canWriteOrders && !canWriteStock ? (
          <p className="text-xs text-muted-foreground">
            Confirm and fulfill need stock write permission.
          </p>
        ) : null}

        <section className="space-y-3">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
              Context
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Order details
            </h2>
          </div>
          <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <MetaItem label="Fulfillment warehouse">
              {order.warehouseName}
            </MetaItem>
            <MetaItem label="Customer">
              {order.customerName ?? "Walk-in"}
            </MetaItem>
            <MetaItem label="Channel">
              {isPos ? "POS till" : "Counter order"}
            </MetaItem>
            {isPos && order.receiptNumber ? (
              <MetaItem label="Receipt">{order.receiptNumber}</MetaItem>
            ) : null}
            {isPos && order.paymentMethod ? (
              <MetaItem label="Payment">
                {paymentMethodLabel(order.paymentMethod)}
                {order.paymentReference
                  ? ` · ${order.paymentReference}`
                  : ""}
              </MetaItem>
            ) : null}
            {isPos && order.discountAmount > 0 ? (
              <MetaItem label="Discount">
                {formatMoney(order.discountAmount)}
              </MetaItem>
            ) : null}
            {isPos && order.amountTendered != null ? (
              <MetaItem label="Tendered / change">
                {formatMoney(order.amountTendered)}
                {order.changeDue != null && order.changeDue > 0
                  ? ` / change ${formatMoney(order.changeDue)}`
                  : ""}
              </MetaItem>
            ) : null}
            <MetaItem label="Subtotal">
              <span className="text-base font-semibold tabular-nums">
                {formatMoney(order.subtotal)}
              </span>
            </MetaItem>
            <MetaItem label="Grand total">
              <span className="text-base font-semibold tabular-nums text-foreground">
                {formatMoney(
                  Math.max(0, order.subtotal - order.discountAmount),
                )}
              </span>
            </MetaItem>
            <MetaItem label="Confirmed">
              {order.confirmedAt
                ? `${formatTimestamp(order.confirmedAt)}${
                    order.confirmedByName ? ` · ${order.confirmedByName}` : ""
                  }`
                : "—"}
            </MetaItem>
            <MetaItem label="Fulfilled">
              {order.fulfilledAt
                ? `${formatTimestamp(order.fulfilledAt)}${
                    order.fulfilledByName ? ` · ${order.fulfilledByName}` : ""
                  }`
                : "—"}
            </MetaItem>
            <MetaItem label="Notes">{order.notes ?? "—"}</MetaItem>
          </dl>
          {isPos && order.receiptNumber ? (
            <div className="space-y-3 border-t border-border pt-4 print:border-0">
              <div className="flex flex-wrap gap-2 print:hidden">
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  onClick={() => window.print()}
                >
                  Print receipt
                </button>
              </div>
              <PosReceipt
                storeName={order.storeName}
                receipt={{
                  receiptNumber: order.receiptNumber,
                  subtotal: order.subtotal,
                  discountAmount: order.discountAmount,
                  grandTotal: Math.max(
                    0,
                    order.subtotal - order.discountAmount,
                  ),
                  amountTendered: order.amountTendered ?? 0,
                  changeDue: order.changeDue ?? 0,
                  paymentMethod: order.paymentMethod ?? "CASH",
                  paymentReference: order.paymentReference,
                  customerName: order.customerName,
                  completedAt: order.fulfilledAt ?? order.createdAt,
                  lines: order.lines.map((l) => ({
                    skuId: l.skuId,
                    code: l.skuCode,
                    name: l.productName,
                    quantity: l.quantity,
                    unitPrice: l.unitPrice,
                  })),
                }}
              />
            </div>
          ) : null}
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
              Lines
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Line items
            </h2>
            <p className="text-xs text-muted-foreground">
              SKU · quantity · unit price · line total (server values).
            </p>
          </div>
          <ul className="divide-y divide-border border-y border-border md:hidden">
            {order.lines.map((line) => (
              <li key={line.id} className="min-w-0 py-3">
                <p className="break-words text-sm font-medium text-foreground">
                  {line.productName}
                </p>
                <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
                  {line.skuCode}
                </p>
                <dl className="mt-3 grid grid-cols-3 gap-3">
                  <div className="min-w-0">
                    <dt className={FIELD_LABEL}>Qty</dt>
                    <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                      {formatQty(line.quantity)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className={FIELD_LABEL}>Unit price</dt>
                    <dd className="mt-0.5 truncate text-sm tabular-nums text-foreground">
                      {formatMoney(line.unitPrice)}
                    </dd>
                  </div>
                  <div className="min-w-0 text-right">
                    <dt className={FIELD_LABEL}>Line total</dt>
                    <dd className="mt-0.5 truncate text-sm font-medium tabular-nums text-foreground">
                      {formatMoney(line.lineTotal)}
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <div className={`${DATA_TABLE_WRAP} hidden rounded-sm border border-border md:block`}>
            <table className={`${DATA_TABLE} min-w-[40rem]`}>
              <thead>
                <tr>
                  <th className={DATA_TH}>SKU</th>
                  <th className={DATA_TH}>Product</th>
                  <th className={DATA_TH_NUMERIC}>Qty</th>
                  <th className={DATA_TH_NUMERIC}>Unit price</th>
                  <th className={DATA_TH_NUMERIC}>Line total</th>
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
                      {formatQty(line.quantity)}
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatMoney(line.unitPrice)}
                    </td>
                    <td className={`${DATA_TD_NUMERIC} font-medium`}>
                      {formatMoney(line.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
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
