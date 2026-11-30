import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import {
  ONBOARDING_STOCK_SKIP_COOKIE,
  ONBOARDING_STOCK_SKIP_MAX_AGE_SECONDS,
} from "@/lib/onboarding/stock-skip-cookie";
import { assessInventoryReadiness } from "@/server/onboarding/inventory-readiness";

export type OnboardingStockContext = {
  storeId: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productName: string;
  skuId: string;
  skuCode: string;
  /** Milestone B — shared inventory readiness (not skip cookie). */
  hasOpeningStock: boolean;
  stockSkipped: boolean;
};

export async function isOnboardingStockSkipped(
  organizationId: string,
): Promise<boolean> {
  const jar = await cookies();
  return jar.get(ONBOARDING_STOCK_SKIP_COOKIE)?.value === organizationId;
}

export async function setOnboardingStockSkipped(
  organizationId: string,
): Promise<void> {
  const jar = await cookies();
  jar.set(ONBOARDING_STOCK_SKIP_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: ONBOARDING_STOCK_SKIP_MAX_AGE_SECONDS,
  });
}

/**
 * First active+enabled product + Main warehouse for the onboarding stock step.
 * Caller must already know the store is in-scope for the actor.
 * `hasOpeningStock` mirrors Milestone B via `assessInventoryReadiness`.
 */
export async function loadOnboardingStockContext(
  storeId: string,
  organizationId: string,
): Promise<OnboardingStockContext | null> {
  const [warehouse, config, readiness, stockSkipped] = await Promise.all([
    prisma.warehouse.findFirst({
      where: { storeId, type: "main", status: "active" },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.productStoreConfiguration.findFirst({
      where: {
        storeId,
        enabled: true,
        product: { organizationId, status: "active" },
      },
      select: {
        product: {
          select: {
            id: true,
            name: true,
            sku: { select: { id: true, code: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    assessInventoryReadiness(storeId),
    isOnboardingStockSkipped(organizationId),
  ]);

  const sku = config?.product.sku;
  if (!warehouse || !config || !sku) return null;

  return {
    storeId,
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    productId: config.product.id,
    productName: config.product.name,
    skuId: sku.id,
    skuCode: sku.code,
    hasOpeningStock: readiness.ready,
    stockSkipped,
  };
}
