import { describe, expect, it } from "vitest";
import {
  computeImportFingerprint,
  fingerprintCanonicalPayload,
  buildCanonicalImportPayload,
  importRowKey,
  isImportPayloadExpired,
  payloadExpiresAtFrom,
  UNFINISHED_IMPORT_PAYLOAD_RETENTION_DAYS,
} from "@/lib/inventory/import-fingerprint";

describe("import fingerprint canonicalization", () => {
  const baseRows = [
    {
      row: 2,
      warehouse: " Main Warehouse ",
      sku: "SKU-1",
      quantity: 10,
      mode: "opening" as const,
      notes: "  hello ",
    },
    {
      row: 3,
      warehouse: "main warehouse",
      sku: "sku-2",
      quantity: 5,
      mode: "receipt" as const,
    },
  ];

  it("is deterministic across equivalent whitespace/case warehouse text", () => {
    const a = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { warehouse: "wh", sku: "sku", quantity: "qty" },
      rows: baseRows,
    });
    const b = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { warehouse: "wh", sku: "sku", quantity: "qty" },
      rows: [
        {
          row: 2,
          warehouse: "main warehouse",
          sku: "SKU-1",
          quantity: 10,
          mode: "opening",
          notes: "hello",
        },
        {
          row: 3,
          warehouse: "Main warehouse",
          sku: "SKU-2",
          quantity: 5,
          mode: "receipt",
        },
      ],
    });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes when quantity or mode changes", () => {
    const a = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { warehouse: "wh", sku: "sku", quantity: "qty" },
      rows: baseRows,
    });
    const b = computeImportFingerprint({
      storeId: "st1",
      defaultMode: "opening",
      mapping: { warehouse: "wh", sku: "sku", quantity: "qty" },
      rows: [{ ...baseRows[0]!, quantity: 11 }, baseRows[1]!],
    });
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });

  it("does not depend on object key insertion order in mapping", () => {
    const payloadA = buildCanonicalImportPayload({
      storeId: "st1",
      defaultMode: "receipt",
      mapping: { sku: "s", warehouse: "w", quantity: "q" },
      rows: [baseRows[0]!],
    });
    const payloadB = buildCanonicalImportPayload({
      storeId: "st1",
      defaultMode: "receipt",
      mapping: { warehouse: "w", quantity: "q", sku: "s" },
      rows: [baseRows[0]!],
    });
    expect(fingerprintCanonicalPayload(payloadA)).toBe(
      fingerprintCanonicalPayload(payloadB),
    );
  });

  it("builds stable row keys", () => {
    expect(importRowKey(" Main ", "Ab")).toBe("main::ab");
  });

  it("computes 30-day payload expiry from createdAt", () => {
    const created = new Date("2026-01-01T00:00:00.000Z");
    const expires = payloadExpiresAtFrom(created);
    expect(expires.toISOString()).toBe("2026-01-31T00:00:00.000Z");
    expect(UNFINISHED_IMPORT_PAYLOAD_RETENTION_DAYS).toBe(30);
    expect(isImportPayloadExpired(expires, new Date("2026-01-30T23:59:59.000Z"))).toBe(
      false,
    );
    expect(isImportPayloadExpired(expires, new Date("2026-01-31T00:00:00.000Z"))).toBe(
      true,
    );
  });
});
