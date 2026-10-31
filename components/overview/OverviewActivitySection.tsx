import Link from "next/link";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  PlusIcon,
} from "@/components/overview/OverviewIcons";
import {
  OVERVIEW_LINK,
  OVERVIEW_ROW,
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
import type { OverviewActivityItem } from "@/server/overview/overview-dashboard-query";
import { formatQty, formatTimestamp } from "@/lib/ui/format";
import { cn } from "@/lib/utils";

function movementLabel(type: string): string {
  const label = type.replaceAll("_", " ").toLowerCase();
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function relativeTime(iso: string, now: number): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) {
      return RELATIVE.format(Math.round(seconds / size), unit);
    }
  }
  return "just now";
}

function movementVisual(item: OverviewActivityItem) {
  const incoming = item.quantityDelta > 0;
  return {
    incoming,
    tone: incoming ? TONE.teal : TONE.amber,
    Icon:
      item.movementType === "OPENING_STOCK"
        ? PlusIcon
        : incoming
          ? ArrowUpIcon
          : ArrowDownIcon,
  };
}

function MovementLabel({ item }: { item: OverviewActivityItem }) {
  const { tone, Icon } = movementVisual(item);
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className={cn(
          "grid size-5 place-items-center rounded-sm border",
          tone.badge,
        )}
      >
        <Icon className="size-3" />
      </span>
      {movementLabel(item.movementType)}
    </span>
  );
}

function SignedQty({ item }: { item: OverviewActivityItem }) {
  const { incoming } = movementVisual(item);
  return (
    <>
      {incoming ? "+" : ""}
      {formatQty(item.quantityDelta)}
    </>
  );
}

type OverviewActivitySectionProps = {
  items: OverviewActivityItem[];
  canReadStock: boolean;
};

export function OverviewActivitySection({
  items,
  canReadStock,
}: OverviewActivitySectionProps) {
  if (!canReadStock) return null;
  const now = Date.now();

  return (
    <section
      aria-labelledby="overview-activity-heading"
      className={OVERVIEW_SURFACE}
    >
      <div className={OVERVIEW_SECTION_HEADER}>
        <h2 id="overview-activity-heading" className={OVERVIEW_SECTION_TITLE}>
          Recent stock movements
        </h2>
        <Link href="/workspace/inventory" className={OVERVIEW_LINK}>
          View all
          <ArrowRightIcon className="size-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <p className="border-t border-border/70 px-4 py-10 text-center text-sm text-muted-foreground">
          Opening stock, receipts, sales, adjustments and transfers will appear
          here as they happen.
        </p>
      ) : (
        <>
          <ul className={cn(OVERVIEW_STACK, "border-t border-border/70")}>
            {items.map((item) => {
              const { tone } = movementVisual(item);
              const content = (
                <>
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-medium text-foreground">
                        {item.productName}
                      </span>
                      <span className="block break-words font-mono text-xs text-muted-foreground">
                        {item.skuCode}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-sm font-semibold tabular-nums",
                        tone.text,
                      )}
                    >
                      <SignedQty item={item} />
                    </span>
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="text-foreground">
                      <MovementLabel item={item} />
                    </span>
                    <span aria-hidden>·</span>
                    <span>{item.warehouseName}</span>
                  </span>
                  <span
                    className="mt-1 block text-xs text-muted-foreground"
                    title={formatTimestamp(item.createdAt)}
                  >
                    {relativeTime(item.createdAt, now)} by {item.createdByName}
                  </span>
                </>
              );
              return (
                <li key={item.id}>
                  {item.href ? (
                    <Link href={item.href} className={OVERVIEW_STACK_ITEM}>
                      {content}
                    </Link>
                  ) : (
                    <div className={OVERVIEW_STACK_ITEM}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>

          <div className={OVERVIEW_TABLE_FRAME}>
            <table className={OVERVIEW_TABLE}>
              <thead>
                <tr>
                  <th className={OVERVIEW_TH}>When</th>
                  <th className={OVERVIEW_TH}>Movement</th>
                  <th className={OVERVIEW_TH}>Product</th>
                  <th className={OVERVIEW_TH}>Warehouse</th>
                  <th className={OVERVIEW_TH_NUM}>Quantity</th>
                  <th className={cn(OVERVIEW_TH, "hidden @4xl:table-cell")}>
                    By
                  </th>
                  <th className={cn(OVERVIEW_TH, "w-10")}>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const { tone } = movementVisual(item);
                  return (
                    <tr key={item.id} className={OVERVIEW_ROW}>
                      <td
                        className={cn(OVERVIEW_TD_MUTED, "whitespace-nowrap")}
                        title={formatTimestamp(item.createdAt)}
                      >
                        {relativeTime(item.createdAt, now)}
                      </td>
                      <td className={cn(OVERVIEW_TD, "whitespace-nowrap")}>
                        <MovementLabel item={item} />
                      </td>
                      <td className={OVERVIEW_TD}>
                        <span className="block font-medium">
                          {item.productName}
                        </span>
                        <span className="block font-mono text-xs text-muted-foreground">
                          {item.skuCode}
                        </span>
                      </td>
                      <td className={OVERVIEW_TD_MUTED}>
                        {item.warehouseName}
                      </td>
                      <td
                        className={cn(
                          OVERVIEW_TD_NUM,
                          "font-semibold",
                          tone.text,
                        )}
                      >
                        <SignedQty item={item} />
                      </td>
                      <td
                        className={cn(
                          OVERVIEW_TD_MUTED,
                          "hidden @4xl:table-cell",
                        )}
                      >
                        {item.createdByName}
                      </td>
                      <td className={cn(OVERVIEW_TD, "text-right")}>
                        {item.href ? (
                          <Link
                            href={item.href}
                            aria-label={`Open ${item.productName} movement`}
                            className="inline-flex text-muted-foreground transition group-hover:text-foreground"
                          >
                            <ArrowRightIcon className="size-4" />
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
