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
  DATA_TD_MUTED,
  DATA_TD_NUMERIC,
  DATA_TH,
  DATA_TH_NUMERIC,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import { formatQty, formatTimestamp } from "@/lib/ui/format";
import type { TransferDetail } from "@/server/inventory/transfer-queries";

type Props = {
  transfer: TransferDetail;
  canWrite: boolean;
};

type ConfirmKind = "ship" | "receive" | "cancel";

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

function lifecycleHint(status: TransferDetail["status"]): string {
  switch (status) {
    case "DRAFT":
      return "Draft — no stock movement yet. Ship decreases source available quantity.";
    case "IN_TRANSIT":
      return "In transit — stock left the source. Receive increases destination on-hand.";
    case "COMPLETED":
      return "Completed — stock is at the destination. Operationally complete.";
    case "CANCELLED":
      return "Cancelled — historical record. In-transit cancels restock the source.";
    default:
      return "";
  }
}

export function TransferDetailView({ transfer, canWrite }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  const canShip = canWrite && transfer.status === "DRAFT";
  const canReceive = canWrite && transfer.status === "IN_TRANSIT";
  const canCancel =
    canWrite &&
    (transfer.status === "DRAFT" || transfer.status === "IN_TRANSIT");
  const hasActions = canShip || canReceive || canCancel;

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
    if (confirmKind === "ship") {
      void postAction(`/api/inventory/transfers/${transfer.id}/ship`);
      return;
    }
    if (confirmKind === "receive") {
      void postAction(`/api/inventory/transfers/${transfer.id}/receive`);
      return;
    }
    if (confirmKind === "cancel") {
      void postAction(`/api/inventory/transfers/${transfer.id}/cancel`, {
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
    ship: {
      title: "Ship this transfer?",
      description: `This will post TRANSFER_OUT and decrease available stock at ${transfer.fromWarehouseName}. The transfer will move to in transit.`,
      confirmLabel: "Ship from source",
    },
    receive: {
      title: "Receive this transfer?",
      description: `This will post TRANSFER_IN and increase on-hand at ${transfer.toWarehouseName}. Opening stock must already exist there for each SKU.`,
      confirmLabel: "Receive at destination",
    },
    cancel: {
      title: "Cancel this transfer?",
      description:
        transfer.status === "IN_TRANSIT"
          ? `This will cancel the transfer and restock ${transfer.fromWarehouseName} (TRANSFER_IN back to source).`
          : "This will cancel the draft transfer. No stock movements have been posted yet.",
      confirmLabel: "Cancel transfer",
      destructive: true,
    },
  };

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Stock transfer"
          description={`${transfer.fromWarehouseName} → ${transfer.toWarehouseName} · Created by ${transfer.createdByName}`}
          actions={
            <Link href="/workspace/transfers" className={BTN_GHOST}>
              Back to transfers
            </Link>
          }
        />
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          <StatusBadge status={transfer.status} />
          <p className="text-xs text-muted-foreground">
            {lifecycleHint(transfer.status)}
          </p>
        </div>

        <section
          className="grid gap-3 border-b border-border pb-4 sm:grid-cols-[1fr_auto_1fr] sm:items-center"
          aria-label="Warehouse route"
        >
          <div className="min-w-0 rounded-sm border border-border bg-surface/20 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Source
            </p>
            <p className="mt-0.5 text-sm font-medium text-foreground">
              {transfer.fromWarehouseName}
            </p>
          </div>
          <p
            className="hidden text-center text-xs text-muted-foreground sm:block"
            aria-hidden
          >
            →
          </p>
          <div className="min-w-0 rounded-sm border border-border bg-surface/20 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Destination
            </p>
            <p className="mt-0.5 text-sm font-medium text-foreground">
              {transfer.toWarehouseName}
            </p>
          </div>
        </section>

        {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}

        {hasActions ? (
          <section
            className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between"
            aria-label="Transfer actions"
          >
            <div className="flex flex-wrap items-end gap-2">
              {canShip ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={pending}
                  onClick={() => {
                    setConfirmFailure(null);
                    setConfirmKind("ship");
                  }}
                >
                  Ship from source
                </button>
              ) : null}
              {canReceive ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={pending}
                  onClick={() => {
                    setConfirmFailure(null);
                    setConfirmKind("receive");
                  }}
                >
                  Receive at destination
                </button>
              ) : null}
            </div>
            {canCancel ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <label className={FIELD_LABEL} htmlFor="xfer-cancel-reason">
                    Cancel reason
                  </label>
                  <input
                    id="xfer-cancel-reason"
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
                  Cancel transfer
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
              Context
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Transfer details
            </h2>
          </div>
          <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <MetaItem label="Shipped">
              {transfer.shippedAt
                ? `${formatTimestamp(transfer.shippedAt)}${
                    transfer.shippedByName
                      ? ` · ${transfer.shippedByName}`
                      : ""
                  }`
                : "—"}
            </MetaItem>
            <MetaItem label="Received">
              {transfer.receivedAt
                ? `${formatTimestamp(transfer.receivedAt)}${
                    transfer.receivedByName
                      ? ` · ${transfer.receivedByName}`
                      : ""
                  }`
                : "—"}
            </MetaItem>
            <MetaItem label="Notes">{transfer.notes ?? "—"}</MetaItem>
          </dl>
          {transfer.status === "CANCELLED" && transfer.cancelReason ? (
            <p className="text-sm text-muted-foreground">
              Cancel reason: {transfer.cancelReason}
              {transfer.cancelledByName
                ? ` · ${transfer.cancelledByName}`
                : ""}
            </p>
          ) : null}
        </section>

        <section className="space-y-3 border-t border-border pt-6">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
              Movement
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Transfer lines
            </h2>
            <p className="text-xs text-muted-foreground">
              SKU · quantity. No unit price — this is a warehouse move, not a
              sale or purchase.
            </p>
          </div>
          <div className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}>
            <table className={`${DATA_TABLE} min-w-[32rem]`}>
              <thead>
                <tr>
                  <th className={DATA_TH}>SKU</th>
                  <th className={DATA_TH}>Product</th>
                  <th className={DATA_TH_NUMERIC}>Requested</th>
                  <th className={DATA_TH_NUMERIC}>Shipped</th>
                </tr>
              </thead>
              <tbody>
                {transfer.lines.map((line) => (
                  <tr key={line.id}>
                    <td className={`${DATA_TD} font-mono text-xs`}>
                      {line.skuCode}
                    </td>
                    <td className={DATA_TD}>{line.productName}</td>
                    <td className={DATA_TD_NUMERIC}>
                      {formatQty(line.quantityRequested)}
                    </td>
                    <td className={DATA_TD_NUMERIC}>
                      {line.quantityShipped != null ? (
                        formatQty(line.quantityShipped)
                      ) : (
                        <span className={DATA_TD_MUTED}>—</span>
                      )}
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
