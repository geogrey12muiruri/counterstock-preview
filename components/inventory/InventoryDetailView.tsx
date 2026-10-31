"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { adjustmentReasonLabel } from "@/lib/validations/inventory";
import {
  pageCountFor,
  type TablePageSize,
} from "@/lib/ui/table-pagination";
import {
  BTN_GHOST,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
  DATA_TD_NUMERIC,
  DATA_TH_NUMERIC,
} from "@/lib/ui/app-shell-styles";
import { formatQty, formatTimestamp } from "@/lib/ui/format";
import type { InventoryBalanceDetail } from "@/server/inventory/inventory-balance-queries";
import type { StockMovementListItem } from "@/server/inventory/inventory-balance-queries";

type Props = {
  balance: InventoryBalanceDetail;
  movements: StockMovementListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export function InventoryDetailView({
  balance,
  movements,
  total,
  page,
  pageSize,
}: Props) {
  const router = useRouter();

  return (
    <PageScaffold
      header={
        <PageHeader
          title={balance.productName}
          description={`${balance.skuCode} · ${balance.warehouseName}`}
          actions={
            <Link href="/workspace/inventory" className={BTN_GHOST}>
              Back
            </Link>
          }
        />
      }
    >
      <div className="space-y-8">
      <section className="space-y-4 rounded-sm border border-border bg-surface/30 p-4 sm:p-5">
        <div className="flex items-baseline gap-3">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">Stock position</span>
          <h2 className="text-base font-semibold tracking-tight text-foreground">Current balance</h2>
        </div>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">On hand</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{formatQty(balance.quantityOnHand)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Reserved</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{formatQty(balance.quantityReserved)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Available</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{formatQty(balance.quantityAvailable)}</dd></div>
        </dl>
      </section>

      <section className="space-y-4 border-t border-border pt-6">
        <div className="flex items-baseline gap-3">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">Audit trail</span>
          <h2 className="text-base font-semibold tracking-tight text-foreground">Movement history</h2>
        </div>
      <ul className="divide-y divide-border border-y border-border md:hidden" aria-label="Inventory movement history">
        {movements.length === 0 ? (
          <li className="py-4 text-sm text-muted-foreground">
            No movements yet.
          </li>
        ) : (
          movements.map((movement) => (
            <li key={movement.id} className="min-w-0 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <StatusBadge status={movement.movementType} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatTimestamp(movement.createdAt)}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {movement.quantityDelta > 0 ? "+" : ""}
                  {formatQty(movement.quantityDelta)}
                </p>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Before → after
                  </dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-foreground">
                    {formatQty(movement.quantityBefore)} →{" "}
                    {formatQty(movement.quantityAfter)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted-foreground">Reason</dt>
                  <dd className="mt-0.5 break-words text-sm text-foreground">
                    {movement.reasonCode
                      ? adjustmentReasonLabel(movement.reasonCode)
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Actor</dt>
                  <dd className="mt-0.5 break-words text-sm text-foreground">
                    {movement.createdBy.name}
                  </dd>
                </div>
                {movement.notes ? (
                  <div className="text-right">
                    <dt className="text-xs text-muted-foreground">Notes</dt>
                    <dd className="mt-0.5 break-words text-sm text-foreground">
                      {movement.notes}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </li>
          ))
        )}
      </ul>

      <div className={`${DATA_TABLE_WRAP} hidden rounded-sm border border-border md:block`}>
        <table className={DATA_TABLE}>
          <thead>
            <tr>
              <th className={DATA_TH}>When</th>
              <th className={DATA_TH}>Type</th>
              <th className={DATA_TH_NUMERIC}>Delta</th>
              <th className={DATA_TH_NUMERIC}>Before → After</th>
              <th className={DATA_TH}>Reason</th>
              <th className={DATA_TH}>Actor</th>
              <th className={DATA_TH}>Notes</th>
            </tr>
          </thead>
          <tbody>
            {movements.length === 0 ? (
              <tr>
                <td className={DATA_TD} colSpan={7}>
                  <span className={DATA_TD_MUTED}>No movements yet.</span>
                </td>
              </tr>
            ) : (
              movements.map((m) => (
                <tr key={m.id}>
                  <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                    {formatTimestamp(m.createdAt)}
                  </td>
                  <td className={DATA_TD}><StatusBadge status={m.movementType} /></td>
                  <td className={DATA_TD_NUMERIC}>
                    {m.quantityDelta > 0 ? `+${formatQty(m.quantityDelta)}` : formatQty(m.quantityDelta)}
                  </td>
                  <td className={DATA_TD_NUMERIC}>
                    {formatQty(m.quantityBefore)} → {formatQty(m.quantityAfter)}
                  </td>
                  <td className={DATA_TD}>
                    {m.reasonCode
                      ? adjustmentReasonLabel(m.reasonCode)
                      : "—"}
                  </td>
                  <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                    {m.createdBy.name}
                  </td>
                  <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                    {m.notes ?? "—"}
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
        pageCount={pageCountFor(total, pageSize)}
        pageSize={pageSize as TablePageSize}
        from={total === 0 ? 0 : (page - 1) * pageSize}
        to={Math.min(total, page * pageSize)}
        noun="movements"
        onPageChange={(p) => {
          router.push(
            `/workspace/inventory/${balance.id}?page=${p + 1}&pageSize=${pageSize}`,
          );
        }}
        onPageSizeChange={(s) => {
          router.push(
            `/workspace/inventory/${balance.id}?page=1&pageSize=${s}`,
          );
        }}
      />
      </section>
      </div>
    </PageScaffold>
  );
}