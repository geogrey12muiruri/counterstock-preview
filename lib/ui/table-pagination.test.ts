import { describe, expect, it } from "vitest";
import {
  clampPageIndex,
  pageCountFor,
  slicePage,
} from "@/lib/ui/table-pagination";

describe("table-pagination", () => {
  it("computes page count", () => {
    expect(pageCountFor(0, 25)).toBe(1);
    expect(pageCountFor(25, 25)).toBe(1);
    expect(pageCountFor(26, 25)).toBe(2);
  });

  it("clamps page index", () => {
    expect(clampPageIndex(-1, 3)).toBe(0);
    expect(clampPageIndex(9, 3)).toBe(2);
  });

  it("slices page window", () => {
    const items = [1, 2, 3, 4, 5];
    const page = slicePage(items, 1, 2);
    expect(page.pageItems).toEqual([3, 4]);
    expect(page.from).toBe(2);
    expect(page.to).toBe(4);
    expect(page.safePage).toBe(1);
  });
});
