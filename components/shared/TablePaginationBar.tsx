"use client";

import {
  BTN_GHOST,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import {
  TABLE_PAGE_SIZE_OPTIONS,
  type TablePageSize,
} from "@/lib/ui/table-pagination";
import { cn } from "@/lib/utils";

type TablePaginationBarProps = {
  total: number;
  filteredTotal: number;
  pageIndex: number;
  pageCount: number;
  pageSize: TablePageSize;
  from: number;
  to: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: TablePageSize) => void;
  noun?: string;
  className?: string;
};

export function TablePaginationBar({
  total,
  filteredTotal,
  pageIndex,
  pageCount,
  pageSize,
  from,
  to,
  onPageChange,
  onPageSizeChange,
  noun = "rows",
  className,
}: TablePaginationBarProps) {
  const showing =
    filteredTotal === 0
      ? `0 ${noun}`
      : `${from + 1}–${to} of ${filteredTotal}${
          filteredTotal !== total ? ` (filtered from ${total})` : ""
        }`;

  return (
    <div
      className={cn(
        "mt-3 flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <p className="text-xs text-muted-foreground">{showing}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${FIELD_LABEL} flex items-center gap-2`}>
          Rows
          <select
            className={`${FIELD_INPUT} h-8 w-auto min-w-[4.5rem]`}
            value={pageSize}
            onChange={(e) =>
              onPageSizeChange(Number(e.target.value) as TablePageSize)
            }
          >
            {TABLE_PAGE_SIZE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={BTN_GHOST}
          disabled={pageIndex <= 0}
          onClick={() => onPageChange(pageIndex - 1)}
        >
          Previous
        </button>
        <span className="text-xs text-muted-foreground">
          Page {pageCount === 0 ? 0 : pageIndex + 1} / {pageCount}
        </span>
        <button
          type="button"
          className={BTN_GHOST}
          disabled={pageIndex >= pageCount - 1}
          onClick={() => onPageChange(pageIndex + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
