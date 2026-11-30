import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";

export type ProductRow = {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
  type: string;
  status: string;
  categoryId: string | null;
  categoryName: string | null;
  trackingPolicy: string;
  isSellable: boolean;
  isPurchasable: boolean;
  skuId: string;
  skuCode: string;
  skuLocked: boolean;
  storeEnabled: boolean | null;
  salesEnabled: boolean | null;
  purchasingEnabled: boolean | null;
  reorderPoint: number | null;
  unitPrice: number | null;
  hasSellPrice: boolean;
  hasOpeningAnywhere: boolean;
  belowReorder: boolean;
};

export type CategoryOption = { id: string; name: string };

export type ProductDraft = {
  name: string;
  description: string;
  brand: string;
  unitLabel: string;
  quantityMode: "discrete" | "measured";
  type: "stocked" | "non_stocked";
  categoryId: string;
  trackingPolicy: "none" | "lot" | "serial";
  isSellable: boolean;
  isPurchasable: boolean;
  skuCode: string;
  /** Create only — activate so inventory/stock-in is allowed. */
  activateOnCreate: boolean;
  enabled: boolean;
  salesEnabled: boolean;
  purchasingEnabled: boolean;
  reorderPoint: string;
  reorderQuantity: string;
};

export type ProductFormMode = "idle" | "create" | "edit";

export function emptyProductDraft(): ProductDraft {
  return {
    name: "",
    description: "",
    brand: "",
    unitLabel: "pcs",
    quantityMode: "discrete",
    type: "stocked",
    categoryId: "",
    trackingPolicy: "none",
    isSellable: true,
    isPurchasable: true,
    skuCode: "",
    activateOnCreate: true,
    enabled: true,
    salesEnabled: true,
    purchasingEnabled: true,
    reorderPoint: "",
    reorderQuantity: "",
  };
}

export function draftFromProduct(p: ProductRow): ProductDraft {
  return {
    name: normalizeProductDisplayName(p.name),
    description: p.description ?? "",
    brand: p.brand ?? "",
    unitLabel: p.unitLabel ?? (p.quantityMode === "measured" ? "m" : "pcs"),
    quantityMode: p.quantityMode === "measured" ? "measured" : "discrete",
    type: p.type === "non_stocked" ? "non_stocked" : "stocked",
    categoryId: p.categoryId ?? "",
    trackingPolicy:
      p.trackingPolicy === "lot" || p.trackingPolicy === "serial"
        ? p.trackingPolicy
        : "none",
    isSellable: p.isSellable,
    isPurchasable: p.isPurchasable,
    skuCode: p.skuCode,
    activateOnCreate: true,
    enabled: p.storeEnabled ?? true,
    salesEnabled: p.salesEnabled ?? true,
    purchasingEnabled: p.purchasingEnabled ?? true,
    reorderPoint: "",
    reorderQuantity: "",
  };
}

export const PRODUCT_LIFECYCLES = [
  { status: "active", label: "Active", tone: "teal" },
  { status: "draft", label: "Draft", tone: "prussian" },
  { status: "inactive", label: "Inactive", tone: "amber" },
  { status: "discontinued", label: "Discontinued", tone: "danger" },
  { status: "archived", label: "Archived", tone: "neutral" },
] as const;

export function productLifecycle(status: string) {
  return (
    PRODUCT_LIFECYCLES.find((l) => l.status === status) ?? {
      status,
      label: status.charAt(0).toUpperCase() + status.slice(1),
      tone: "neutral" as const,
    }
  );
}

export { trackingPolicyLabel as trackingLabel } from "@/lib/catalogue/tracking-policy";

/** Existing catalogue lifecycle transitions — do not invent new ones. */
export function lifecycleActions(
  status: string,
): { action: string; label: string }[] {
  switch (status) {
    case "draft":
      return [
        { action: "activate", label: "Activate" },
        { action: "archive", label: "Archive" },
      ];
    case "active":
      return [
        { action: "deactivate", label: "Deactivate" },
        { action: "discontinue", label: "Discontinue" },
      ];
    case "inactive":
      return [
        { action: "activate", label: "Activate" },
        { action: "discontinue", label: "Discontinue" },
      ];
    case "discontinued":
      return [{ action: "archive", label: "Archive" }];
    default:
      return [];
  }
}
