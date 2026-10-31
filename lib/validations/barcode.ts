import { z } from "zod";
import {
  detectBarcodeSymbology,
  isPlausibleBarcodeValue,
  normalizeBarcodeValue,
} from "@/lib/barcode/normalize";

export const barcodeSymbologySchema = z.enum([
  "EAN_13",
  "EAN_8",
  "UPC_A",
  "CODE_128",
  "OTHER",
]);

export const barcodeSourceSchema = z.enum([
  "MANUAL",
  "CAMERA",
  "SCANNER",
  "IMPORT",
]);

export const barcodeValueSchema = z
  .string()
  .transform((v) => normalizeBarcodeValue(v))
  .refine(isPlausibleBarcodeValue, {
    message: "Barcode must be 4–64 characters without spaces.",
  });

export const registerProductBarcodeBodySchema = z.object({
  storeId: z.string().min(1),
  value: barcodeValueSchema,
  symbology: barcodeSymbologySchema.optional(),
  source: barcodeSourceSchema.optional().default("MANUAL"),
});

export const resolveBarcodeQuerySchema = z.object({
  storeId: z.string().min(1),
  value: barcodeValueSchema,
  /** Workflow the caller will feed — affects permission + payload shape. */
  purpose: z.enum(["pos", "catalogue", "inventory"]).default("catalogue"),
  warehouseId: z.string().min(1).optional(),
});

export type RegisterProductBarcodeBody = z.infer<
  typeof registerProductBarcodeBodySchema
>;
export type ResolveBarcodeQuery = z.infer<typeof resolveBarcodeQuerySchema>;

export function symbologyForRegistration(
  value: string,
  explicit?: z.infer<typeof barcodeSymbologySchema>,
): z.infer<typeof barcodeSymbologySchema> {
  return explicit ?? detectBarcodeSymbology(value);
}
