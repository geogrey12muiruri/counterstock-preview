import { z } from "zod";
import type { PolicyUser } from "@/lib/rbac";
import { canInStore } from "@/server/tenancy/store-access";
import { prisma } from "@/server/db/client";
import {
  runInventoryIntegrityChecks,
  type IntegrityCheckReport,
} from "@/server/inventory/inventory-integrity";

export const inventoryIntegrityQuerySchema = z.object({
  warehouseId: z.string().min(1).optional(),
  /** Cap returned findings (default 500). */
  limit: z.coerce.number().int().min(1).max(2000).optional(),
  /** Skip per-movement chain walk for faster scans. */
  skipMovementChain: z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
});

export type InventoryIntegrityQuery = z.infer<
  typeof inventoryIntegrityQuerySchema
>;

/**
 * Authorized, store-scoped integrity scan (G26). Read-only.
 */
export async function checkInventoryIntegrity(
  actor: PolicyUser,
  storeId: string,
  query: Partial<InventoryIntegrityQuery> = {},
): Promise<
  | { ok: true; report: IntegrityCheckReport }
  | { ok: false; status: 403 | 404; error: string; code?: string }
> {
  if (!(await canInStore(actor, "stock.read", storeId))) {
    return { ok: false, status: 403, error: "Forbidden", code: "FORBIDDEN" };
  }

  if (query.warehouseId) {
    const wh = await prisma.warehouse.findFirst({
      where: { id: query.warehouseId, storeId },
      select: { id: true },
    });
    if (!wh) {
      return {
        ok: false,
        status: 404,
        error: "Warehouse not found in this store.",
        code: "WAREHOUSE_NOT_FOUND",
      };
    }
  }

  const report = await runInventoryIntegrityChecks({
    storeId,
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.limit ? { findingLimit: query.limit } : {}),
    skipMovementChain: query.skipMovementChain ?? false,
  });

  return { ok: true, report };
}
