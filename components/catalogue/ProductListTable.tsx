"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  RowActionsMenu,
  type RowActionItem,
} from "@/components/shared/RowActionsMenu";
import {
  lifecycleActions,
  productLifecycle,
  trackingLabel,
  type ProductRow,
} from "@/components/catalogue/product-types";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";
import { DATA_ROW_ACTIVE } from "@/lib/ui/app-shell-styles";
import {
  BRAND_ACTION,
  SURFACE_EMPTY,
  SURFACE_ROW,
  SURFACE_ROW_LINK,
  SURFACE_STACK,
  SURFACE_TABLE,
  SURFACE_TABLE_FRAME,
  SURFACE_TD,
  SURFACE_TD_MUTED,
  SURFACE_TH,
  TONE,
  TONE_BADGE,
} from "@/lib/ui/data-surface-styles";
import { cn } from "@/lib/utils";

type ProductListTableProps = {
  pageItems: ProductRow[];
  totalCount: number;
  showAll: boolean;
  canWrite: boolean;
  editingId: string | null;
  busyId: string | null;
  onEdit: (product: ProductRow) => void;
  onLifecycle: (productId: string, action: string) => void;
  onCreate?: () => void;
};

function LifecycleBadge({ status }: { status: string }) {
  const lifecycle = productLifecycle(status);
  const tone = TONE[lifecycle.tone];
  return (
    <span className={cn(TONE_BADGE, tone.badge)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", tone.dot)} />
      {lifecycle.label}
    </span>
  );
}

function StoreState({ enabled }: { enabled: boolean | null }) {
  if (enabled === null) {
    return <span className="text-muted-foreground">Not in this store</span>;
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5",
        enabled ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          enabled ? TONE.teal.dot : TONE.neutral.dot,
        )}
      />
      {enabled ? "Enabled" : "Disabled"}
    </span>
  );
}

/**
 * Product records — consumes prepared page rows; no fetch/filter logic.
 * Catalogue identity only — no inventory quantities. Narrow sections get
 * stacked rows, wide sections a table; both carry the same fields and actions.
 */
export function ProductListTable({
  pageItems,
  totalCount,
  showAll,
  canWrite,
  editingId,
  busyId,
  onEdit,
  onLifecycle,
  onCreate,
}: ProductListTableProps) {
  const router = useRouter();

  function actionsFor(p: ProductRow): RowActionItem[] {
    return [
      {
        id: "open",
        label: "Open product",
        onSelect: () => router.push(`/workspace/products/${p.id}`),
      },
      ...(canWrite
        ? [
            {
              id: "edit",
              label: editingId === p.id ? "Editing…" : "Edit",
              onSelect: () => onEdit(p),
              disabled: busyId !== null,
            },
            ...lifecycleActions(p.status).map((a) => ({
              id: a.action,
              label: busyId === p.id ? "Working…" : a.label,
              onSelect: () => onLifecycle(p.id, a.action),
              tone:
                a.action === "archive" || a.action === "discontinue"
                  ? ("danger" as const)
                  : ("default" as const),
              disabled: busyId !== null,
            })),
          ]
        : []),
    ];
  }

  if (pageItems.length === 0) {
    const catalogueEmpty = totalCount === 0;
    return (
      <div className={SURFACE_EMPTY} role="status">
        <p className="text-sm font-medium text-foreground">
          {catalogueEmpty
            ? showAll
              ? "The catalogue is empty"
              : "No products in this store yet"
            : "No matching products"}
        </p>
        <p className="max-w-sm text-pretty text-xs text-muted-foreground">
          {catalogueEmpty
            ? showAll
              ? "Add a product to establish its catalogue identity and SKU, or import a file."
              : "Add a product, import a file, or switch to All catalogue to enable existing ones."
            : "Try a different search or lifecycle filter."}
        </p>
        {catalogueEmpty && canWrite && onCreate ? (
          <button
            type="button"
            className={cn(BRAND_ACTION, "mt-3")}
            onClick={onCreate}
          >
            Add product
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <ul className={cn(SURFACE_STACK, "border-t border-border/70")}>
        {pageItems.map((p) => {
          const name = normalizeProductDisplayName(p.name);
          return (
            <li
              key={p.id}
              className={cn(
                "flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-hover @lg:px-5",
                editingId === p.id && DATA_ROW_ACTIVE,
              )}
            >
              <Link
                href={`/workspace/products/${p.id}`}
                className="min-w-0 flex-1"
              >
                <span className={cn("block", SURFACE_ROW_LINK)}>{name}</span>
                <span className="block break-words text-xs text-muted-foreground">
                  <span className="font-mono">{p.skuCode}</span>
                  {p.categoryName ? ` · ${p.categoryName}` : null}
                  {p.unitLabel ? ` · ${p.unitLabel}` : null}
                  {p.brand ? ` · ${p.brand}` : null}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                  <LifecycleBadge status={p.status} />
                  {p.trackingPolicy !== "none" ? (
                    <span className="text-muted-foreground">
                      {trackingLabel(p.trackingPolicy)}
                    </span>
                  ) : null}
                  {showAll ? <StoreState enabled={p.storeEnabled} /> : null}
                </span>
              </Link>
              <div className="shrink-0">
                <RowActionsMenu
                  label={`Actions for ${name}`}
                  disabled={busyId !== null}
                  items={actionsFor(p)}
                />
              </div>
            </li>
          );
        })}
      </ul>

      <div className={SURFACE_TABLE_FRAME}>
        <table className={SURFACE_TABLE}>
          <thead>
            <tr>
              <th className={SURFACE_TH}>Product</th>
              <th className={SURFACE_TH}>Category</th>
              <th className={SURFACE_TH}>Status</th>
              {showAll ? <th className={SURFACE_TH}>This store</th> : null}
              <th className={cn(SURFACE_TH, "hidden @4xl:table-cell")}>
                Tracking
              </th>
              <th className={cn(SURFACE_TH, "w-12")}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((p) => {
              const name = normalizeProductDisplayName(p.name);
              return (
                <tr
                  key={p.id}
                  className={cn(
                    SURFACE_ROW,
                    editingId === p.id && DATA_ROW_ACTIVE,
                  )}
                >
                  <td className={SURFACE_TD}>
                    <Link
                      href={`/workspace/products/${p.id}`}
                      className={cn("block", SURFACE_ROW_LINK)}
                    >
                      {name}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {p.skuCode}
                    </span>
                  </td>
                  <td className={SURFACE_TD_MUTED}>{p.categoryName ?? "—"}</td>
                  <td className={SURFACE_TD}>
                    <LifecycleBadge status={p.status} />
                  </td>
                  {showAll ? (
                    <td className={SURFACE_TD}>
                      <StoreState enabled={p.storeEnabled} />
                    </td>
                  ) : null}
                  <td
                    className={cn(SURFACE_TD_MUTED, "hidden @4xl:table-cell")}
                  >
                    {trackingLabel(p.trackingPolicy)}
                  </td>
                  <td className={SURFACE_TD}>
                    <RowActionsMenu
                      label={`Actions for ${name}`}
                      disabled={busyId !== null}
                      items={actionsFor(p)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
