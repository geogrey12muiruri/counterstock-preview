/**
 * Presentation-only formatters (Feature 5 · Phase 3).
 * Do not use for domain math — display only.
 */

function toNumber(value: number | string): number {
  if (typeof value === "number") return value;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Money display: min 2 / max 4 fraction digits, no currency symbol.
 * Zero → `0.00`. Preserves negatives.
 */
export function formatMoney(value: number | string): string {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return (0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

/**
 * Quantity display: integers by default. Zero → `0`.
 */
export function formatQty(value: number | string): string {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return "—";
  if (Number.isInteger(n)) {
    return n.toLocaleString(undefined, {
      maximumFractionDigits: 0,
    });
  }
  return n.toLocaleString(undefined, {
    maximumFractionDigits: 4,
  });
}

/** Locale short date. */
export function formatDate(value: Date | string | number): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Locale date + time. */
export function formatTimestamp(value: Date | string | number): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}
