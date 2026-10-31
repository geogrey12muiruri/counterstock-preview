/**
 * Shared barcode string normalisation for CounterStock.
 * Decoding (camera/scanner) is separate from structural/checksum validation.
 */

export type DetectedSymbology =
  | "EAN_13"
  | "EAN_8"
  | "UPC_A"
  | "CODE_128"
  | "OTHER";

/** Trim and strip internal whitespace — preserve digits/leading zeros. */
export function normalizeBarcodeValue(raw: string): string {
  return raw.trim().replace(/\s+/g, "");
}

/**
 * Accept ordinary retail and supplier codes without inventing numbers.
 * Length 4–64 printable ASCII (excludes spaces after normalisation).
 */
export function isPlausibleBarcodeValue(value: string): boolean {
  if (value.length < 4 || value.length > 64) return false;
  return /^[\x21-\x7E]+$/.test(value);
}

function gtinChecksumValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length - 1; i++) {
    const n = Number(digits[digits.length - 2 - i]);
    sum += i % 2 === 0 ? n * 3 : n;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(digits[digits.length - 1]);
}

/**
 * Best-effort symbology hint. Never rejects registration solely on checksum —
 * callers may store OTHER for internal supplier codes.
 */
export function detectBarcodeSymbology(value: string): DetectedSymbology {
  if (/^\d{13}$/.test(value) && gtinChecksumValid(value)) return "EAN_13";
  if (/^\d{8}$/.test(value) && gtinChecksumValid(value)) return "EAN_8";
  if (/^\d{12}$/.test(value) && gtinChecksumValid(value)) return "UPC_A";
  if (/^[\x21-\x7E]{4,64}$/.test(value) && /[A-Za-z]/.test(value)) {
    return "CODE_128";
  }
  if (/^\d{12,14}$/.test(value)) {
    // Digit length matches retail GTIN family but checksum failed → OTHER.
    return "OTHER";
  }
  return "OTHER";
}
