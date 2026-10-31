/** SKU code normalization and validation (Phase 1). */

const SKU_CODE_RE = /^[A-Z0-9._-]{1,64}$/;

export function normalizeSkuCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidSkuCode(code: string): boolean {
  return SKU_CODE_RE.test(code);
}

/**
 * Derive a candidate SKU from a product name (collision retries happen in service).
 */
export function generateSkuCodeFromName(name: string, salt = ""): string {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const base = slug.length > 0 ? slug : "ITEM";
  const suffix = salt ? `-${salt}` : "";
  const code = `PRD-${base}${suffix}`;
  return code.slice(0, 64);
}
