import { describe, expect, it } from "vitest";
import {
  createScanDeduper,
  isScannerTerminatorKey,
} from "@/lib/scanning/scan-session";

describe("createScanDeduper", () => {
  it("accepts the first value and suppresses rapid duplicates", () => {
    const accept = createScanDeduper(1000);
    expect(accept("5901234123457", 1000)).toBe(true);
    expect(accept("5901234123457", 1500)).toBe(false);
    expect(accept("5901234123457", 2100)).toBe(true);
  });

  it("allows a different value immediately", () => {
    const accept = createScanDeduper(1000);
    expect(accept("AAA", 1000)).toBe(true);
    expect(accept("BBB", 1100)).toBe(true);
  });

  it("rejects blank", () => {
    expect(createScanDeduper()("   ")).toBe(false);
  });
});

describe("isScannerTerminatorKey", () => {
  it("recognises Enter and Tab", () => {
    expect(isScannerTerminatorKey("Enter")).toBe(true);
    expect(isScannerTerminatorKey("Tab")).toBe(true);
    expect(isScannerTerminatorKey("a")).toBe(false);
  });
});
