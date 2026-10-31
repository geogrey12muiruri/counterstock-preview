import Link from "next/link";
import { ArrowRightIcon } from "@/components/overview/OverviewIcons";
import {
  OVERVIEW_SECTION_COUNT,
  OVERVIEW_SECTION_HEADER,
  OVERVIEW_SECTION_TITLE,
  OVERVIEW_STACK,
  OVERVIEW_STACK_ITEM,
  OVERVIEW_SURFACE,
  OVERVIEW_ROW,
  OVERVIEW_TABLE,
  OVERVIEW_TABLE_FRAME,
  OVERVIEW_TD,
  OVERVIEW_TD_MUTED,
  OVERVIEW_TH,
  TONE,
  type OverviewTone,
} from "@/components/overview/overview-styles";
import { StatusBadge } from "@/components/shared/StatusBadge";
import type {
  OverviewAttentionItem,
  OverviewDomainCounts,
} from "@/server/overview/overview-dashboard-query";
import { cn } from "@/lib/utils";

type Signal = {
  label: string;
  value: number;
  displayValue?: string;
  detail: string;
  href: string;
  tone: OverviewTone;
  /** Sales/performance metrics — excluded from “needs attention” sum. */
  informational?: boolean;
};

export function buildOverviewSignals(
  counts: OverviewDomainCounts,
  access: {
    canReadStock: boolean;
    canReadOrders: boolean;
    canReadPurchasing: boolean;
  },
): Signal[] {
  const stockAlerts = counts.zeroStock + counts.lowStock;
  const openOrders = counts.draftOrders + counts.confirmedOrders;
  const signals: Array<Signal | null> = [
    access.canReadOrders
      ? {
          label: "Open orders",
          value: openOrders,
          detail:
            openOrders === 0
              ? "No counter work waiting"
              : `${counts.draftOrders} draft · ${counts.confirmedOrders} to fulfil`,
          href:
            counts.confirmedOrders > 0
              ? "/workspace/orders?status=CONFIRMED"
              : "/workspace/orders?status=DRAFT",
          tone: "amber",
        }
      : null,
    access.canReadStock
      ? {
          label: "Stock alerts",
          value: stockAlerts,
          detail:
            stockAlerts === 0
              ? "Nothing below reorder point"
              : `${counts.zeroStock} out · ${counts.lowStock} low`,
          href:
            counts.zeroStock > 0
              ? "/workspace/inventory?includeZero=1"
              : "/workspace/inventory?lowStock=1",
          tone: counts.zeroStock > 0 ? "danger" : "amber",
        }
      : null,
    access.canReadPurchasing
      ? {
          label: "Awaiting delivery",
          value: counts.openPurchaseOrders,
          detail:
            counts.openPurchaseOrders === 0
              ? "No deliveries expected"
              : `Purchase order${counts.openPurchaseOrders === 1 ? "" : "s"} to receive`,
          href: "/workspace/purchasing",
          tone: "amber",
        }
      : null,
    access.canReadStock
      ? {
          label: "In transit",
          value: counts.inTransitTransfers,
          detail:
            counts.inTransitTransfers === 0
              ? "No transfers moving"
              : `Transfer${counts.inTransitTransfers === 1 ? "" : "s"} between warehouses`,
          href: "/workspace/transfers?status=IN_TRANSIT",
          tone: "prussian",
        }
      : null,
  ];
  return signals.filter((signal): signal is Signal => signal !== null);
}

export function attentionSignalTotal(signals: Signal[]): number {
  return signals
    .filter((s) => !s.informational)
    .reduce((sum, s) => sum + s.value, 0);
}

const COLS: Record<number, string> = {
  1: "@3xl:grid-cols-1",
  2: "@3xl:grid-cols-2",
  3: "@3xl:grid-cols-3",
  4: "@3xl:grid-cols-4",
  5: "@3xl:grid-cols-5",
};

export function OverviewMetricStrip({ signals }: { signals: Signal[] }) {
  if (signals.length === 0) return null;

  return (
    <div className={OVERVIEW_SURFACE}>
      <dl
        aria-label="Today at a glance"
        className={cn("grid grid-cols-2", COLS[signals.length])}
      >
        {signals.map((signal, index) => {
          const active = signal.value > 0;
          const tone = active ? TONE[signal.tone] : TONE.teal;
          return (
            <div
              key={signal.label}
              className={cn(
                "min-w-0 border-border/70",
                index % 2 === 1 && "border-l",
                index >= 2 && "border-t @3xl:border-t-0",
                index > 0 && "@3xl:border-l",
              )}
            >
              <Link
                href={signal.href}
                className="group flex h-full flex-col px-4 py-4 transition-colors hover:bg-surface-hover focus-visible:bg-surface-selected focus-visible:outline-none @lg:px-5 @lg:py-5"
              >
                <dt className="flex items-start gap-2 text-xs font-medium text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1 size-1.5 shrink-0 rounded-full",
                      tone.dot,
                    )}
                  />
                  <span className="min-w-0">{signal.label}</span>
                  <ArrowRightIcon className="ml-auto size-3.5 shrink-0 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                </dt>
                <dd className="mt-2">
                  <span
                    className={cn(
                      "block text-2xl font-semibold tabular-nums tracking-tight @lg:text-3xl",
                      active ? tone.text : "text-foreground",
                    )}
                  >
                    {signal.displayValue ?? signal.value}
                  </span>
                  <span className="mt-1 block text-pretty text-xs leading-snug text-muted-foreground">
                    {signal.detail}
                  </span>
                </dd>
              </Link>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

const DOMAIN_LABEL: Record<OverviewAttentionItem["domain"], string> = {
  inventory: "Stock",
  orders: "Sales",
  purchasing: "Purchasing",
  transfers: "Transfers",
};

const DOMAIN_TONE: Record<OverviewAttentionItem["domain"], OverviewTone> = {
  inventory: "danger",
  orders: "amber",
  purchasing: "amber",
  transfers: "prussian",
};

function DomainLabel({ domain }: { domain: OverviewAttentionItem["domain"] }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full", TONE[DOMAIN_TONE[domain]].dot)}
      />
      {DOMAIN_LABEL[domain]}
    </span>
  );
}

export function OverviewAttentionTable({
  items,
}: {
  items: OverviewAttentionItem[];
}) {
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="overview-attention-heading"
      className={OVERVIEW_SURFACE}
    >
      <div className={OVERVIEW_SECTION_HEADER}>
        <h2 id="overview-attention-heading" className={OVERVIEW_SECTION_TITLE}>
          Needs attention
          <span className={OVERVIEW_SECTION_COUNT}>{items.length}</span>
        </h2>
      </div>

      <ul className={OVERVIEW_STACK}>
        {items.map((item) => (
          <li key={item.id}>
            <Link href={item.href} className={OVERVIEW_STACK_ITEM}>
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0 font-medium text-foreground">
                  {item.title}
                </span>
                <StatusBadge status={item.status} className="shrink-0" />
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {item.detail}
              </span>
              <span className="mt-2 block text-xs text-muted-foreground">
                <DomainLabel domain={item.domain} />
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className={OVERVIEW_TABLE_FRAME}>
        <table className={OVERVIEW_TABLE}>
          <thead>
            <tr>
              <th className={OVERVIEW_TH}>Item</th>
              <th className={OVERVIEW_TH}>Area</th>
              <th className={OVERVIEW_TH}>Why</th>
              <th className={OVERVIEW_TH}>Status</th>
              <th className={cn(OVERVIEW_TH, "w-10")}>
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className={OVERVIEW_ROW}>
                <td className={OVERVIEW_TD}>
                  <Link
                    href={item.href}
                    className="font-medium text-foreground hover:text-primary"
                  >
                    {item.title}
                  </Link>
                </td>
                <td className={cn(OVERVIEW_TD_MUTED, "whitespace-nowrap")}>
                  <DomainLabel domain={item.domain} />
                </td>
                <td className={OVERVIEW_TD_MUTED}>{item.detail}</td>
                <td className={OVERVIEW_TD}>
                  <StatusBadge status={item.status} />
                </td>
                <td className={cn(OVERVIEW_TD, "text-right")}>
                  <Link
                    href={item.href}
                    aria-label={`Open ${item.title}`}
                    className="inline-flex text-muted-foreground transition group-hover:text-foreground"
                  >
                    <ArrowRightIcon className="size-4" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
