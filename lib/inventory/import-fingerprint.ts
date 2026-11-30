import { createHash } from "node:crypto";
import type { InventoryColumnMapping } from "@/lib/inventory/import-columns";

export const UNFINISHED_IMPORT_PAYLOAD_RETENTION_DAYS = 30;

export type CanonicalImportRow = {
  row: number;
  warehouse: string;
  sku: string;
  quantity: number;
  mode: "opening" | "receipt";
  notes: string | null;
};

export type CanonicalImportPayload = {
  storeId: string;
  defaultMode: "opening" | "receipt";
  mapping: Record<string, string>;
  rows: CanonicalImportRow[];
};

/** Normalize free-text warehouse / SKU for row keys and fingerprint stability. */
export function normalizeImportIdentityText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Fixed decimal string for fingerprint (avoids float formatting drift). */
export function canonicalQuantityString(quantity: number): string {
  if (!Number.isFinite(quantity)) {
    throw new Error("quantity must be finite");
  }
  return quantity.toFixed(4);
}

export function importRowKey(warehouse: string, sku: string): string {
  return `${normalizeImportIdentityText(warehouse)}::${normalizeImportIdentityText(sku)}`;
}

function stableMapping(mapping: InventoryColumnMapping): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["warehouse", "sku", "quantity", "notes", "mode"] as const) {
    const v = mapping[key];
    if (typeof v === "string" && v.length > 0) {
      out[key] = v;
    }
  }
  return out;
}

/**
 * Build the canonical payload used for SHA-256 fingerprinting.
 *
 * Included: storeId, defaultMode, mapping snapshot, ordered rows with
 * normalized warehouse/sku text, fixed quantity string source (number),
 * mode, and notes (null when absent).
 *
 * Excluded: submissionKey, batchId, timestamps, filenames, raw CSV text,
 * unresolved warehouse/sku UUIDs, volatile request metadata.
 *
 * Row order: ascending source row number (stable, meaningful for UX).
 */
export function buildCanonicalImportPayload(input: {
  storeId: string;
  defaultMode: "opening" | "receipt";
  mapping: InventoryColumnMapping;
  rows: Array<{
    row: number;
    warehouse: string;
    sku: string;
    quantity: number;
    mode: "opening" | "receipt";
    notes?: string;
  }>;
}): CanonicalImportPayload {
  const rows: CanonicalImportRow[] = [...input.rows]
    .map((r) => ({
      row: r.row,
      warehouse: normalizeImportIdentityText(r.warehouse),
      sku: normalizeImportIdentityText(r.sku),
      quantity: r.quantity,
      mode: r.mode,
      notes: r.notes && r.notes.trim().length > 0 ? r.notes.trim() : null,
    }))
    .sort((a, b) => a.row - b.row || a.warehouse.localeCompare(b.warehouse) || a.sku.localeCompare(b.sku));

  return {
    storeId: input.storeId,
    defaultMode: input.defaultMode,
    mapping: stableMapping(input.mapping),
    rows,
  };
}

/** Deterministic JSON: sorted object keys at every level; arrays keep order. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

/**
 * Fingerprint uses quantity as a canonical fixed decimal string inside the
 * hashed object so numeric formatting cannot drift across runtimes.
 */
export function fingerprintCanonicalPayload(
  payload: CanonicalImportPayload,
): string {
  const forHash = {
    storeId: payload.storeId,
    defaultMode: payload.defaultMode,
    mapping: payload.mapping,
    rows: payload.rows.map((r) => ({
      row: r.row,
      warehouse: r.warehouse,
      sku: r.sku,
      quantity: canonicalQuantityString(r.quantity),
      mode: r.mode,
      notes: r.notes,
    })),
  };
  return createHash("sha256").update(stableStringify(forHash)).digest("hex");
}

export function computeImportFingerprint(input: {
  storeId: string;
  defaultMode: "opening" | "receipt";
  mapping: InventoryColumnMapping;
  rows: Array<{
    row: number;
    warehouse: string;
    sku: string;
    quantity: number;
    mode: "opening" | "receipt";
    notes?: string;
  }>;
}): { fingerprint: string; canonical: CanonicalImportPayload } {
  const canonical = buildCanonicalImportPayload(input);
  return {
    fingerprint: fingerprintCanonicalPayload(canonical),
    canonical,
  };
}

export function payloadExpiresAtFrom(createdAt: Date): Date {
  const d = new Date(createdAt.getTime());
  d.setUTCDate(d.getUTCDate() + UNFINISHED_IMPORT_PAYLOAD_RETENTION_DAYS);
  return d;
}

export function isImportPayloadExpired(
  payloadExpiresAt: Date,
  now: Date = new Date(),
): boolean {
  return now.getTime() >= payloadExpiresAt.getTime();
}
