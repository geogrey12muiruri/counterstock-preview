/**
 * Shared scan session helpers — hardware-agnostic decoded-string handling.
 */

export type ScanSource = "camera" | "keyboard" | "manual";

export type DecodedScan = {
  value: string;
  source: ScanSource;
  at: number;
};

/**
 * Suppress duplicate submissions of the same value within a short window
 * (camera frame bursts or keyboard wedge + Enter double-fire).
 */
export function createScanDeduper(windowMs = 1200) {
  let lastValue = "";
  let lastAt = 0;

  return function shouldAccept(value: string, now = Date.now()): boolean {
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (trimmed === lastValue && now - lastAt < windowMs) return false;
    lastValue = trimmed;
    lastAt = now;
    return true;
  };
}

/** Detect keyboard-wedge terminator (Enter / Tab) without fighting normal typing. */
export function isScannerTerminatorKey(key: string): boolean {
  return key === "Enter" || key === "Tab";
}
