import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatMoney,
  formatQty,
  formatTimestamp,
} from "@/lib/ui/format";

describe("formatMoney", () => {
  it("formats zero as two decimals", () => {
    expect(formatMoney(0)).toMatch(/0([.,]0{2})$/);
  });

  it("uses at least two fraction digits", () => {
    const s = formatMoney(12);
    expect(s).toMatch(/12([.,]0{2})/);
  });

  it("allows up to four fraction digits", () => {
    const s = formatMoney(12.3456);
    expect(s.replace(/[^\d]/g, "")).toContain("123456");
  });

  it("preserves negatives", () => {
    expect(formatMoney(-3.5)).toContain("-");
  });

  it("accepts numeric strings", () => {
    expect(formatMoney("10.5")).toMatch(/10/);
  });

  it("returns em dash for invalid", () => {
    expect(formatMoney("nope")).toBe("—");
  });
});

describe("formatQty", () => {
  it("formats integers without forced decimals", () => {
    expect(formatQty(0)).toBe("0");
    expect(formatQty(49)).toBe("49");
  });

  it("preserves non-integers with limited precision", () => {
    expect(formatQty(1.5)).toMatch(/1/);
  });

  it("returns em dash for invalid", () => {
    expect(formatQty(Number.NaN)).toBe("—");
  });
});

describe("formatDate / formatTimestamp", () => {
  it("formats a valid date", () => {
    const d = new Date("2026-09-15T12:00:00.000Z");
    expect(formatDate(d)).not.toBe("—");
    expect(formatTimestamp(d)).not.toBe("—");
  });

  it("returns em dash for invalid", () => {
    expect(formatDate("not-a-date")).toBe("—");
    expect(formatTimestamp("not-a-date")).toBe("—");
  });
});
