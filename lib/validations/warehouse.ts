import { z } from "zod";

export const WAREHOUSE_TYPES = ["main", "satellite", "transit", "other"] as const;

export type WarehouseTypeValue = (typeof WAREHOUSE_TYPES)[number];

export const createWarehouseBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  type: z.enum(WAREHOUSE_TYPES).default("main"),
  address: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const updateWarehouseBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  code: z
    .string()
    .trim()
    .max(32)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  type: z.enum(WAREHOUSE_TYPES).optional(),
  address: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  status: z.enum(["active", "inactive"]).optional(),
});

export type CreateWarehouseBody = z.infer<typeof createWarehouseBodySchema>;
export type UpdateWarehouseBody = z.infer<typeof updateWarehouseBodySchema>;

export function warehouseTypeLabel(type: string): string {
  switch (type) {
    case "main":
      return "Main";
    case "satellite":
      return "Satellite";
    case "transit":
      return "Transit";
    default:
      return "Other";
  }
}
