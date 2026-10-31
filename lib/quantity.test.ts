import { describe, expect, it } from "vitest";
import {
  hasValidQtyScale,
  isPositiveQuantity,
  isValidForQuantityMode,
  isValidNonNegativeForQuantityMode,
  lineAmount,
  roundQty,
} from "@/lib/quantity";

describe("quantity helpers", () => {
  it("accepts 4dp scale and rejects finer precision", () => {
    expect(hasValidQtyScale(4.5)).toBe(true);
    expect(hasValidQtyScale(6.25)).toBe(true);
    expect(hasValidQtyScale(1.00001)).toBe(false);
    expect(roundQty(1.00001)).toBe(1);
  });

  it("enforces discrete vs measured modes", () => {
    expect(isValidForQuantityMode(3, "discrete")).toBe(true);
    expect(isValidForQuantityMode(3.5, "discrete")).toBe(false);
    expect(isValidForQuantityMode(4.5, "measured")).toBe(true);
    expect(isPositiveQuantity(0)).toBe(false);
  });

  it("allows zero for non-negative mode checks (setTo counted qty)", () => {
    expect(isValidNonNegativeForQuantityMode(0, "discrete")).toBe(true);
    expect(isValidNonNegativeForQuantityMode(0, "measured")).toBe(true);
    expect(isValidNonNegativeForQuantityMode(1.5, "discrete")).toBe(false);
    expect(isValidNonNegativeForQuantityMode(1.5, "measured")).toBe(true);
    expect(isValidNonNegativeForQuantityMode(-1, "discrete")).toBe(false);
    expect(isValidNonNegativeForQuantityMode(1.00001, "measured")).toBe(false);
  });

  it("computes line amounts at money scale", () => {
    expect(lineAmount(4.5, 100)).toBe(450);
    expect(lineAmount(2, 12.3456)).toBe(24.6912);
  });
});
