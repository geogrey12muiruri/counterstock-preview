/**
 * Display / storage helpers for catalogue product names.
 * Import sheets often mix ALL CAPS, Title Case, and punctuation — normalize
 * for a consistent table without inventing new product meaning.
 */

const PRESERVE_UPPER = new Set([
  "IU",
  "ML",
  "MLS",
  "MG",
  "MCG",
  "G",
  "KG",
  "CM",
  "MM",
  "INJ",
  "IV",
  "IM",
  "SC",
  "PO",
  "HME",
  "PRD",
  "SKU",
  "USP",
  "BP",
  "EP",
  "DNA",
  "RNA",
  "COVID",
  "HIV",
  "ECG",
  "EEG",
  "CT",
  "MRI",
  "OR",
  "ICU",
  "ER",
  "OT",
]);

/** Tokens that stay uppercase when they match gauge/size patterns (G18, 5ML, 10CM). */
const UNITISH = /^(?:\d+(?:\.\d+)?)?(?:IU|ML|MLS|MG|MCG|G|KG|CM|MM)$/i;
const GAUGE = /^G\d+$/i;

function titleWord(raw: string): string {
  if (!raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;

  const upper = trimmed.toUpperCase();
  if (PRESERVE_UPPER.has(upper)) return upper;
  if (UNITISH.test(trimmed) || GAUGE.test(trimmed)) return upper;

  // Keep short all-caps codes (≤4) like "1'S" fragments handled below
  if (/^[A-Z0-9]{1,4}$/.test(trimmed) && /[A-Z]/.test(trimmed)) {
    return upper;
  }

  // Possessive / pack counts: 100's → 100's
  if (/^\d+'?s$/i.test(trimmed)) {
    return trimmed.toLowerCase().replace(/(\d+)/, (_, n: string) => n);
  }

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

/**
 * Normalize a product name for display and persistence.
 * - Collapses whitespace
 * - Turns dimension `*` into `×`
 * - Title-cases words; keeps common pharma/unit tokens uppercase
 */
export function normalizeProductDisplayName(name: string): string {
  let s = name.replace(/\u00a0/g, " ").trim();
  if (!s) return s;

  // Dimension separators: 10CM *10CM → 10CM × 10CM
  s = s.replace(/\s*\*\s*/g, " × ");
  // Soften angle brackets used as “less than”: <100mls → < 100mls
  s = s.replace(/<\s*/g, "< ").replace(/>\s*/g, "> ");
  // Space around slashes for readability: Betadine/Povidone → Betadine / Povidone
  s = s.replace(/\s*\/\s*/g, " / ");
  // Space before attached parentheses: 100's(green) → 100's (green)
  s = s.replace(/(\S)\(/g, "$1 (");
  // Collapse whitespace
  s = s.replace(/\s+/g, " ").trim();

  // Split on spaces but keep punctuation attached to tokens where useful
  const parts = s.split(" ").map((token) => {
    // Parenthetical: (human) → (Human)
    const paren = token.match(/^\((.+)\)$/);
    if (paren?.[1]) {
      return `(${titleWord(paren[1])})`;
    }
    // Trailing punctuation
    const m = token.match(/^(.+?)([,.;:]+)$/);
    if (m?.[1] && m[2]) {
      return `${titleWord(m[1])}${m[2]}`;
    }
    return titleWord(token);
  });

  return parts.join(" ");
}
