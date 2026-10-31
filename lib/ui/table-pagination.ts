export const TABLE_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export type TablePageSize = (typeof TABLE_PAGE_SIZE_OPTIONS)[number];

export function clampPageIndex(pageIndex: number, pageCount: number): number {
  if (pageCount <= 0) return 0;
  return Math.min(Math.max(0, pageIndex), pageCount - 1);
}

export function pageCountFor(total: number, pageSize: number): number {
  if (total <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

export function slicePage<T>(
  items: T[],
  pageIndex: number,
  pageSize: number,
): { pageItems: T[]; pageCount: number; safePage: number; from: number; to: number } {
  const pageCount = pageCountFor(items.length, pageSize);
  const safePage = clampPageIndex(pageIndex, pageCount);
  const from = items.length === 0 ? 0 : safePage * pageSize;
  const to = Math.min(items.length, from + pageSize);
  return {
    pageItems: items.slice(from, to),
    pageCount,
    safePage,
    from,
    to,
  };
}
