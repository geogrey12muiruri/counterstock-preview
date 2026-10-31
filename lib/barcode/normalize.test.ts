import { describe, expect, it } from "vitest";
import {
  detectBarcodeSymbology,
  isPlausibleBarcodeValue,
  normalizeBarcodeValue,
} from "@/lib/barcode/normalize";

describe("normalizeBarcodeValue", () => {
  it("trims and removes internal whitespace", () => {
    expect(normalizeBarcodeValue("  5901234123457 ")).toBe("5901234123457");
    expect(normalizeBarcodeValue("590 1234 123457")).toBe("5901234123457");
  });
});

describe("isPlausibleBarcodeValue", () => {
  it("rejects too short / too long / spaces", () => {
    expect(isPlausibleBarcodeValue("12")).toBe(false);
    expect(isPlausibleBarcodeValue("a".repeat(65))).toBe(false);
    expect(isPlausibleBarcodeValue("12 34")).toBe(false);
  });

  it("accepts retail and supplier-style codes", () => {
    expect(isPlausibleBarcodeValue("5901234123457")).toBe(true);
    expect(isPlausibleBarcodeValue("SUP-BOX-001")).toBe(true);
  });
});

describe("detectBarcodeSymbology", () => {
  it("detects valid EAN-13", () => {
    expect(detectBarcodeSymbology("5901234123457")).toBe("EAN_13");
  });

  it("falls back to OTHER for digit strings with bad checksum", () => {
    expect(detectBarcodeSymbology("5901234123450")).toBe("OTHER");
  });

  it("hints CODE_128 for alphanumeric", () => {
    expect(detectBarcodeSymbology("ABC12345")).toBe("CODE_128");
  });
});
