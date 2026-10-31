import { prisma } from "@/server/db/client";

export type SetupStepId =
  | "warehouse"
  | "team"
  | "catalogue"
  | "stock";

export type SetupStep = {
  id: SetupStepId;
  title: string;
  description: string;
  href: string;
  done: boolean;
  cta: string;
};

export type StoreSetupChecklist = {
  storeId: string;
  steps: SetupStep[];
  completedCount: number;
  total: number;
  allDone: boolean;
  /** First incomplete step — primary recommended action. */
  recommendedNext: SetupStep | null;
};

/**
 * Derive first-run setup progress for a store (no persistence — live counts).
 *
 * Per-store guide, not onboarding eligibility (which is organization-level).
 * No actor: callers must pass a store id they have already verified access to.
 */
export async function getStoreSetupChecklist(
  storeId: string,
): Promise<StoreSetupChecklist> {
  const [warehouseCount, memberCount, enabledProductCount, openingStockCount] =
    await Promise.all([
      prisma.warehouse.count({
        where: { storeId, status: "active" },
      }),
      prisma.storeMember.count({ where: { storeId } }),
      prisma.productStoreConfiguration.count({
        where: { storeId, enabled: true, product: { status: "active" } },
      }),
      prisma.stockMovement.count({
        where: {
          movementType: "OPENING_STOCK",
          warehouse: { storeId },
          sku: {
            product: {
              storeConfigs: { some: { storeId, enabled: true } },
            },
          },
        },
      }),
    ]);

  const steps: SetupStep[] = [
    {
      id: "warehouse",
      title: "Confirm where stock is kept",
      description:
        "Stock is tracked in stock areas. Keep at least one active area (Main is typical).",
      href: "/workspace/warehouses",
      done: warehouseCount >= 1,
      cta: "View stock areas",
    },
    {
      id: "catalogue",
      title: "Add products you sell",
      description:
        "Add the items you sell or stock, then make them available at this location.",
      href: "/workspace/products",
      done: enabledProductCount >= 1,
      cta: "Add products",
    },
    {
      id: "stock",
      title: "Tell us how many you have",
      description:
        "Record opening stock so you can see what you have on hand.",
      href: "/workspace/inventory",
      done: openingStockCount >= 1,
      cta: "Set stock",
    },
    {
      id: "team",
      title: "Invite someone to help",
      description:
        "Add a teammate after stock is set up. They register first, then you assign them here.",
      href: "/workspace/team",
      done: memberCount >= 2,
      cta: "Invite teammate",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const recommendedNext = steps.find((s) => !s.done) ?? null;

  return {
    storeId,
    steps,
    completedCount,
    total: steps.length,
    allDone: completedCount === steps.length,
    recommendedNext,
  };
}
