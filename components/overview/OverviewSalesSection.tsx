import Link from "next/link";
import { ArrowRightIcon } from "@/components/overview/OverviewIcons";
import {
  OVERVIEW_LINK,
  OVERVIEW_ROW,
  OVERVIEW_SECTION_COUNT,
  OVERVIEW_SECTION_HEADER,
  OVERVIEW_SECTION_TITLE,
  OVERVIEW_STACK,
  OVERVIEW_STACK_ITEM,
  OVERVIEW_SURFACE,
  OVERVIEW_TABLE,
  OVERVIEW_TABLE_FRAME,
  OVERVIEW_TD,
  OVERVIEW_TD_MUTED,
  OVERVIEW_TD_NUM,
  OVERVIEW_TH,
  OVERVIEW_TH_NUM,
  TONE,
} from "@/components/overview/overview-styles";
import type { OverviewSalesPulse } from "@/server/overview/overview-dashboard-query";
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import { BRAND_ACTION } from "@/lib/ui/data-surface-styles";
import { cn } from "@/lib/utils";

function paymentLabel(method: string | null): string {
  if (!method) return "—";
  return method.replaceAll("_", " ").toLowerCase();
}

function channelLabel(channel: "POS" | "COUNTER_ORDER"): string {
  return channel === "POS" ? "Till" : "Counter";
}

type OverviewSalesSectionProps = {
  pulse: OverviewSalesPulse;
  canCheckout: boolean;
};

export function OverviewSalesSection({
  pulse,
  canCheckout,
}: OverviewSalesSectionProps) {
  const hasSales = pulse.todaySaleCount > 0;

  return (
    <section
      aria-labelledby="overview-sales-heading"
      className={OVERVIEW_SURFACE}
    >
      <div className={OVERVIEW_SECTION_HEADER}>
        <h2 id="overview-sales-heading" className={OVERVIEW_SECTION_TITLE}>
          Today&apos;s sales
          {hasSales ? (
            <span className={OVERVIEW_SECTION_COUNT}>
              {pulse.todaySaleCount}
            </span>
          ) : null}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {canCheckout ? (
            <Link href="/workspace/till" className={BRAND_ACTION}>
              Open till
              <ArrowRightIcon className="size-4" />
            </Link>
          ) : (
            <Link href="/workspace/till" className={OVERVIEW_LINK}>
              View till
              <ArrowRightIcon className="size-3.5" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px border-t border-border/70 @3xl:grid-cols-3">
        <div className="px-4 py-4 @lg:px-5 @lg:py-5">
          <p className="text-xs font-medium text-muted-foreground">
            Sales value today
          </p>
          <p
            className={cn(
              "mt-2 text-2xl font-semibold tabular-nums tracking-tight @lg:text-3xl",
              hasSales ? TONE.teal.text : "text-foreground",
            )}
          >
            {formatMoney(pulse.todayRevenue)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Fulfilled till + counter (UTC day) — not cash collected
          </p>
        </div>
        <div className="border-l border-border/70 px-4 py-4 @lg:px-5 @lg:py-5">
          <p className="text-xs font-medium text-muted-foreground">Sales</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground @lg:text-3xl">
            {pulse.todaySaleCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {pulse.todayTillCount} till · {pulse.todayCounterFulfilledCount}{" "}
            counter
          </p>
        </div>
        <div className="col-span-2 border-t border-border/70 px-4 py-4 @3xl:col-span-1 @3xl:border-l @3xl:border-t-0 @lg:px-5 @lg:py-5">
          <p className="text-xs font-medium text-muted-foreground">
            Still open
          </p>
          <p
            className={cn(
              "mt-2 text-2xl font-semibold tabular-nums tracking-tight @lg:text-3xl",
              pulse.openCounterOrders > 0 ? TONE.amber.text : "text-foreground",
            )}
          >
            {pulse.openCounterOrders}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {pulse.openCounterOrders === 0
              ? "No drafts or reserved counter orders"
              : "Draft or confirmed — fulfill to count as a sale"}
          </p>
        </div>
      </div>

      {pulse.paymentBreakdown.length > 0 ? (
        <div className="border-t border-border/70 px-4 py-3 @lg:px-5">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            By payment method
          </h3>
          <ul className="mt-2 space-y-1 text-sm">
            {pulse.paymentBreakdown.map((row) => (
              <li
                key={row.paymentMethod}
                className="flex justify-between gap-3 tabular-nums"
              >
                <span className="text-muted-foreground">
                  {paymentLabel(row.paymentMethod)} · {row.count}
                </span>
                <span className="font-medium text-foreground">
                  {formatMoney(row.total)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pulse.topProducts.length > 0 ? (
        <div className="border-t border-border/70 px-4 py-3 @lg:px-5">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Products sold today
          </h3>
          <ul className="mt-2 space-y-1 text-sm">
            {pulse.topProducts.map((row) => (
              <li
                key={row.skuId}
                className="flex justify-between gap-3 tabular-nums"
              >
                <span className="min-w-0 truncate text-muted-foreground">
                  {row.skuCode} · {row.productName}
                </span>
                <span className="shrink-0 font-medium text-foreground">
                  {formatQty(row.quantity)}
                  {row.unitLabel ? ` ${row.unitLabel}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pulse.recentSales.length > 0 ? (
        <>
          <div className="border-t border-border/70 px-4 py-3 @lg:px-5">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Recent sales
            </h3>
          </div>

          <ul className={OVERVIEW_STACK}>
            {pulse.recentSales.map((sale) => (
              <li key={sale.id}>
                <Link href={sale.href} className={OVERVIEW_STACK_ITEM}>
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-medium text-foreground">
                      {sale.label}
                    </span>
                    <span className="shrink-0 tabular-nums font-medium text-foreground">
                      {formatMoney(sale.grandTotal)}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {channelLabel(sale.channel)} ·{" "}
                    {sale.customerName ?? "Walk-in"} ·{" "}
                    {sale.channel === "POS"
                      ? paymentLabel(sale.paymentMethod)
                      : "fulfilled"}{" "}
                    · {formatTimestamp(sale.fulfilledAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div className={OVERVIEW_TABLE_FRAME}>
            <table className={OVERVIEW_TABLE}>
              <thead>
                <tr>
                  <th className={OVERVIEW_TH}>Sale</th>
                  <th className={OVERVIEW_TH}>Channel</th>
                  <th className={OVERVIEW_TH}>Customer</th>
                  <th className={OVERVIEW_TH}>When</th>
                  <th className={OVERVIEW_TH_NUM}>Total</th>
                  <th className={cn(OVERVIEW_TH, "w-10")}>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pulse.recentSales.map((sale) => (
                  <tr key={sale.id} className={OVERVIEW_ROW}>
                    <td className={OVERVIEW_TD}>
                      <Link
                        href={sale.href}
                        className="font-medium text-foreground hover:text-primary"
                      >
                        {sale.label}
                      </Link>
                    </td>
                    <td className={OVERVIEW_TD_MUTED}>
                      {channelLabel(sale.channel)}
                    </td>
                    <td className={OVERVIEW_TD_MUTED}>
                      {sale.customerName ?? "Walk-in"}
                    </td>
                    <td className={cn(OVERVIEW_TD_MUTED, "whitespace-nowrap")}>
                      {formatTimestamp(sale.fulfilledAt)}
                    </td>
                    <td className={OVERVIEW_TD_NUM}>
                      {formatMoney(sale.grandTotal)}
                    </td>
                    <td className={cn(OVERVIEW_TD, "text-right")}>
                      <Link
                        href={sale.href}
                        aria-label={`Open ${sale.label}`}
                        className="inline-flex text-muted-foreground"
                      >
                        <ArrowRightIcon className="size-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="border-t border-border/70 px-4 py-4 text-sm text-muted-foreground @lg:px-5">
          No fulfilled sales yet today. Till checkout or fulfilling a counter
          order will show here.
        </p>
      )}
    </section>
  );
}
