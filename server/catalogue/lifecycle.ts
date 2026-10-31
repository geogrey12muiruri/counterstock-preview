import type { ProductStatus } from "@prisma/client";

/** Spec §7.2. No transition returns to draft; archived only restores to inactive. */
const TRANSITIONS: Record<ProductStatus, readonly ProductStatus[]> = {
  draft: ["active", "archived"],
  active: ["inactive", "discontinued"],
  inactive: ["active", "discontinued"],
  discontinued: ["archived"],
  archived: ["inactive"],
};

export const PRODUCT_LIFECYCLE_ACTIONS = [
  "activate",
  "deactivate",
  "discontinue",
  "archive",
  "restore",
] as const;

export type ProductLifecycleAction = (typeof PRODUCT_LIFECYCLE_ACTIONS)[number];

/**
 * Each action names one edge set; `deactivate` and `restore` both end in
 * inactive but start from different states, so the source must match too.
 */
const ACTIONS: Record<
  ProductLifecycleAction,
  { from: readonly ProductStatus[]; to: ProductStatus }
> = {
  activate: { from: ["draft", "inactive"], to: "active" },
  deactivate: { from: ["active"], to: "inactive" },
  discontinue: { from: ["active", "inactive"], to: "discontinued" },
  archive: { from: ["draft", "discontinued"], to: "archived" },
  restore: { from: ["archived"], to: "inactive" },
};

export function canTransitionProductStatus(
  from: ProductStatus,
  to: ProductStatus,
): boolean {
  if (from === to) return false;
  return TRANSITIONS[from].includes(to);
}

/** Target status for `action` from `from`, or null when the action is not allowed there. */
export function resolveLifecycleAction(
  from: ProductStatus,
  action: ProductLifecycleAction,
): ProductStatus | null {
  const rule = ACTIONS[action];
  if (!rule.from.includes(from)) return null;
  return canTransitionProductStatus(from, rule.to) ? rule.to : null;
}

/** Fields editable via UpdateProduct (not lifecycle). */
export function isProductMetadataEditable(status: ProductStatus): boolean {
  return status === "draft" || status === "active" || status === "inactive";
}
