/**
 * Inventory list search — tokenized, case-insensitive matching across
 * product name, description, SKU code, and warehouse name.
 */

export type InventorySearchableRow = {
  productName: string;
  skuCode: string;
  warehouseName: string;
  description?: string | null;
};

/** Split query into meaningful tokens (whitespace). */
export function tokenizeInventoryQuery(q: string): string[] {
  return q
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/** Lowercase + collapse separators so "prd-atro" ≈ "prd atro". */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** Compact form without hyphens/spaces for SKU-ish matching. */
export function compactSearchText(value: string): string {
  return normalizeSearchText(value).replace(/[-\s]+/g, "");
}

function fieldMatchesToken(field: string, token: string): boolean {
  const nField = normalizeSearchText(field);
  const nToken = normalizeSearchText(token);
  if (!nToken) return true;
  if (nField.includes(nToken)) return true;
  const cField = compactSearchText(field);
  const cToken = compactSearchText(token);
  return cToken.length > 0 && cField.includes(cToken);
}

/** True when every token hits at least one searchable field. */
export function inventoryRowMatchesQuery(
  row: InventorySearchableRow,
  q: string,
): boolean {
  const tokens = tokenizeInventoryQuery(q);
  if (tokens.length === 0) return true;

  return tokens.every(
    (token) =>
      fieldMatchesToken(row.productName, token) ||
      fieldMatchesToken(row.skuCode, token) ||
      fieldMatchesToken(row.warehouseName, token) ||
      (row.description
        ? fieldMatchesToken(row.description, token)
        : false),
  );
}

/**
 * Higher = better. Prefers exact / prefix SKU, then name prefix, then contains.
 */
export function scoreInventorySearchMatch(
  row: InventorySearchableRow,
  q: string,
): number {
  const tokens = tokenizeInventoryQuery(q);
  if (tokens.length === 0) return 0;

  const sku = normalizeSearchText(row.skuCode);
  const name = normalizeSearchText(row.productName);
  const skuCompact = compactSearchText(row.skuCode);
  let score = 0;

  for (const token of tokens) {
    const t = normalizeSearchText(token);
    const tc = compactSearchText(token);

    if (sku === t || skuCompact === tc) score += 100;
    else if (sku.startsWith(t) || skuCompact.startsWith(tc)) score += 60;
    else if (sku.includes(t) || skuCompact.includes(tc)) score += 40;

    if (name === t) score += 50;
    else if (name.startsWith(t)) score += 30;
    else if (name.includes(t)) score += 15;

    if (fieldMatchesToken(row.warehouseName, token)) score += 10;
    if (row.description && fieldMatchesToken(row.description, token)) {
      score += 8;
    }
  }

  return score;
}

/**
 * Broad Prisma OR clauses so the DB pre-filters candidates; AND is applied
 * in memory via inventoryRowMatchesQuery.
 */
export function buildBroadProductSearchOr(
  q: string,
):
  | Array<
      | { name: { contains: string; mode: "insensitive" } }
      | { description: { contains: string; mode: "insensitive" } }
      | { sku: { code: { contains: string; mode: "insensitive" } } }
    >
  | undefined {
  const tokens = tokenizeInventoryQuery(q);
  if (tokens.length === 0) return undefined;

  const clauses: Array<
    | { name: { contains: string; mode: "insensitive" } }
    | { description: { contains: string; mode: "insensitive" } }
    | { sku: { code: { contains: string; mode: "insensitive" } } }
  > = [];

  for (const token of tokens) {
    clauses.push(
      { name: { contains: token, mode: "insensitive" } },
      { description: { contains: token, mode: "insensitive" } },
      { sku: { code: { contains: token, mode: "insensitive" } } },
    );
  }

  return clauses;
}
