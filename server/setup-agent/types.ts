import { z } from "zod";
import type { SetupWorkflowStage } from "@prisma/client";

/** Local key for a store requested in this session (not a DB id). */
export const storeRequirementSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Store key must be alphanumeric, _ or -."),
  name: z.string().trim().min(1).max(120),
  code: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const assignmentRequirementSchema = z
  .object({
    email: z.string().trim().email().max(255),
    memberRole: z.enum(["owner", "operator"]).default("operator"),
    storeKey: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    existingStoreId: z.string().trim().min(1).max(64).optional(),
  })
  .refine(
    (v) =>
      (Boolean(v.storeKey) && !v.existingStoreId) ||
      (!v.storeKey && Boolean(v.existingStoreId)),
    {
      message: "Provide exactly one of storeKey or existingStoreId.",
      path: ["storeKey"],
    },
  );

export const catalogueRequirementSchema = z.object({
  storeId: z.string().trim().min(1).max(64),
  csvText: z.string().min(1).max(2_000_000),
  activate: z.boolean().default(true),
  enableForStore: z.boolean().default(true),
  createMissingCategories: z.boolean().default(true),
});

export const priceRequirementSchema = z.object({
  storeId: z.string().trim().min(1).max(64),
  skuCode: z.string().trim().min(1).max(64),
  unitPrice: z
    .number()
    .finite()
    .positive()
    .refine((n) => Math.round(n * 10000) / 10000 === n, {
      message: "Unit price supports at most 4 decimal places.",
    }),
});

export const openingStockRequirementSchema = z.object({
  storeId: z.string().trim().min(1).max(64),
  /** Optional — defaults to the store's Main warehouse when omitted. */
  warehouseId: z.string().trim().min(1).max(64).optional(),
  skuCode: z.string().trim().min(1).max(64),
  quantity: z.number().finite().positive(),
  notes: z.string().trim().max(500).optional(),
});

/**
 * Executable requirements only — fields CounterStock can apply today.
 */
export const setupRequirementsSchema = z.object({
  businessNameConfirm: z.string().trim().min(1).max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  stores: z.array(storeRequirementSchema).max(20).default([]),
  assignments: z.array(assignmentRequirementSchema).max(50).default([]),
  catalogue: catalogueRequirementSchema.optional(),
  prices: z.array(priceRequirementSchema).max(500).default([]),
  openingStock: z.array(openingStockRequirementSchema).max(500).default([]),
});

export type SetupRequirements = z.infer<typeof setupRequirementsSchema>;
export type StoreRequirement = z.infer<typeof storeRequirementSchema>;
export type AssignmentRequirement = z.infer<typeof assignmentRequirementSchema>;
export type CatalogueRequirement = z.infer<typeof catalogueRequirementSchema>;

export const WORKFLOW_STAGE_ORDER: SetupWorkflowStage[] = [
  "org_structure",
  "catalogue",
  "pricing",
  "opening_stock",
  "completed",
];

export function nextWorkflowStage(
  stage: SetupWorkflowStage,
): SetupWorkflowStage {
  const idx = WORKFLOW_STAGE_ORDER.indexOf(stage);
  if (idx < 0 || idx >= WORKFLOW_STAGE_ORDER.length - 1) return "completed";
  return WORKFLOW_STAGE_ORDER[idx + 1]!;
}

export type ProposalActionCreateStore = {
  key: string;
  type: "create_store";
  input: { name: string; code: string; organizationId: string };
};

export type ProposalActionAssign = {
  key: string;
  type: "assign_store_member";
  input: {
    email: string;
    memberRole: "owner" | "operator";
    storeActionKey?: string;
    existingStoreId?: string;
  };
};

export type ProposalActionImportProducts = {
  key: string;
  type: "import_products";
  input: {
    storeId: string;
    activate: boolean;
    enableForStore: boolean;
    createMissingCategories: boolean;
    csvSha256: string;
    rowCount: number;
  };
};

export type ProposalActionSetPrice = {
  key: string;
  type: "set_store_sku_price";
  input: {
    storeId: string;
    skuId: string;
    skuCode: string;
    unitPrice: number;
  };
};

export type ProposalActionOpeningStock = {
  key: string;
  type: "record_opening_stock";
  input: {
    storeId: string;
    warehouseId: string;
    skuId: string;
    skuCode: string;
    quantity: number;
    notes?: string;
  };
};

export type ProposalAction =
  | ProposalActionCreateStore
  | ProposalActionAssign
  | ProposalActionImportProducts
  | ProposalActionSetPrice
  | ProposalActionOpeningStock;

export type ProposalBlockedItem = {
  code: string;
  message: string;
  relatedKey?: string;
};

export type ProposalSnapshot = {
  organizationId: string;
  organizationName: string;
  version: number;
  workflowStage: SetupWorkflowStage;
  billing: {
    plan: string;
    effectivePlan: string;
    maxStores: number | null;
    maxSeats: number | null;
    storeCount: number;
    seatCount: number;
  };
  requirementsSummary: {
    requestedStoreCount: number;
    requestedAssignmentCount: number;
    catalogueRows?: number;
    priceCount?: number;
    openingStockCount?: number;
  };
  actions: ProposalAction[];
  blocked: ProposalBlockedItem[];
  warnings: string[];
};
