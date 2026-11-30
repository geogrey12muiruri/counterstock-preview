/**
 * G5 — Tracking policy honesty.
 * Schema enum retains `lot` / `serial` for forward compatibility, but inventory
 * does not enforce them yet. New writes must only use `none`.
 */

export const TRACKING_POLICIES = ["none", "lot", "serial"] as const;
export type TrackingPolicyValue = (typeof TRACKING_POLICIES)[number];

/** Policies accepted on create / update / import until G19 enforcement exists. */
export const WRITABLE_TRACKING_POLICIES = ["none"] as const;
export type WritableTrackingPolicy = (typeof WRITABLE_TRACKING_POLICIES)[number];

export const TRACKING_POLICY_UNSUPPORTED_MESSAGE =
  'Lot and serial tracking are not available yet. Use trackingPolicy "none" until inventory enforcement ships.';

export function isTrackingPolicyValue(value: string): value is TrackingPolicyValue {
  return (TRACKING_POLICIES as readonly string[]).includes(value);
}

export function isWritableTrackingPolicy(
  value: string,
): value is WritableTrackingPolicy {
  return (WRITABLE_TRACKING_POLICIES as readonly string[]).includes(value);
}

export function isUnenforcedTrackingPolicy(value: string): boolean {
  return value === "lot" || value === "serial";
}

/** Operator-facing label. Legacy lot/serial are labeled as not enforced. */
export function trackingPolicyLabel(policy: string): string {
  if (policy === "lot") return "Lot (configured, not enforced)";
  if (policy === "serial") return "Serial (configured, not enforced)";
  return "Not tracked";
}
