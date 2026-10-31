import { z } from "zod";

const optionalTrimmed = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const optionalNotes = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

export const createCustomerBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => v === undefined || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
      message: "Invalid email.",
    }),
  phone: optionalTrimmed,
  notes: optionalNotes,
});

export const updateCustomerBodySchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  email: z
    .string()
    .trim()
    .email("Invalid email.")
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  phone: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  notes: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  status: z.enum(["active", "archived"]).optional(),
});

export const customerListQuerySchema = z.object({
  status: z.enum(["active", "archived"]).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateCustomerBody = z.infer<typeof createCustomerBodySchema>;
export type UpdateCustomerBody = z.infer<typeof updateCustomerBodySchema>;
export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;
