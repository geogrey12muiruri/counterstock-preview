import { z } from "zod";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { orgRoleCanCreateStore } from "@/lib/tenancy/organization-roles";
import { checkEntitlement } from "@/server/billing/entitlements";
import { resolveStoreAccess } from "@/server/tenancy/store-access";

const optionalCodeCreate = z
  .string()
  .trim()
  .max(32)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

/** Clearable code on update: omit = leave; "" / null = clear. */
const optionalCodeUpdate = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null || v.length === 0) return null;
    return v;
  });

export const createStoreBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: optionalCodeCreate,
  organizationId: z.string().min(1).optional(),
});

export const updateStoreBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    code: optionalCodeUpdate,
    status: z.enum(["active", "inactive"]).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined || v.code !== undefined || v.status !== undefined,
    { message: "At least one field is required." },
  );

export type CreateStoreBody = z.infer<typeof createStoreBodySchema>;
export type UpdateStoreBody = z.infer<typeof updateStoreBodySchema>;

export type StoreSummary = {
  id: string;
  name: string;
  code: string | null;
  status: string;
  organizationId: string;
};

async function resolveCreatableOrganization(
  userId: string,
  preferredOrganizationId?: string,
): Promise<
  | {
      ok: true;
      organizationId: string;
    }
  | { ok: false; status: 403 | 404; error: string }
> {
  const memberships = await prisma.organizationMember.findMany({
    where: {
      userId,
      status: "active",
      organization: { status: "active" },
    },
    select: {
      organizationId: true,
      role: true,
    },
  });

  const creatable = memberships.filter((m) =>
    orgRoleCanCreateStore(m.role),
  );
  if (creatable.length === 0) {
    return {
      ok: false,
      status: 403,
      error: "Only organization owners or admins can create stores.",
    };
  }

  let chosen = preferredOrganizationId
    ? creatable.find((m) => m.organizationId === preferredOrganizationId)
    : undefined;
  if (!chosen && creatable.length === 1) chosen = creatable[0];
  if (!chosen && !preferredOrganizationId) chosen = creatable[0];
  if (!chosen) {
    return {
      ok: false,
      status: 403,
      error: "Not allowed to create a store in that organization.",
    };
  }

  return {
    ok: true,
    organizationId: chosen.organizationId,
  };
}

/**
 * Create a store in an Organization the user owns/admins.
 * Entitlement: Organization.Subscription plan limits (not User.plan).
 */
export async function createStoreForOrganization(
  user: PolicyUser,
  input: CreateStoreBody,
): Promise<
  | { ok: true; store: StoreSummary }
  | { ok: false; status: 403 | 404 | 409 | 500; error: string }
> {
  const orgGate = await resolveCreatableOrganization(
    user.id,
    input.organizationId,
  );
  if (!orgGate.ok) {
    return { ok: false, status: orgGate.status, error: orgGate.error };
  }

  const entitlement = await checkEntitlement(
    orgGate.organizationId,
    "create_store",
  );
  if (!entitlement.ok) {
    return { ok: false, status: 403, error: entitlement.error };
  }

  if (input.code) {
    const clash = await prisma.store.findFirst({
      where: {
        organizationId: orgGate.organizationId,
        code: input.code,
      },
    });
    if (clash) {
      return { ok: false, status: 409, error: "Store code already in use." };
    }
  }

  try {
    const store = await prisma.store.create({
      data: {
        name: input.name,
        organizationId: orgGate.organizationId,
        ...(input.code ? { code: input.code } : {}),
        createdById: user.id,
        members: {
          create: {
            userId: user.id,
            memberRole: "owner",
          },
        },
        warehouses: {
          create: {
            organizationId: orgGate.organizationId,
            name: "Main warehouse",
            type: "main",
          },
        },
      },
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        organizationId: true,
      },
    });
    return { ok: true, store };
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { ok: false, status: 409, error: "Store code already in use." };
    }
    return { ok: false, status: 500, error: "Could not create store." };
  }
}

/** @deprecated Use createStoreForOrganization */
export const createStoreForAdmin = createStoreForOrganization;

/**
 * Update store — requires store access + org team/create capability.
 */
export async function updateStoreForAdmin(
  user: PolicyUser,
  storeId: string,
  input: UpdateStoreBody,
): Promise<
  | { ok: true; store: StoreSummary }
  | { ok: false; status: 403 | 404 | 409 | 500; error: string }
> {
  const access = await resolveStoreAccess(user, storeId);
  if (!access || !orgRoleCanCreateStore(access.organizationRole)) {
    return { ok: false, status: 403, error: "Only organization owners or admins can update stores." };
  }

  const existing = await prisma.store.findUnique({
    where: { id: storeId },
    select: {
      id: true,
      name: true,
      code: true,
      status: true,
      organizationId: true,
    },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  if (input.code !== undefined && input.code !== null) {
    const clash = await prisma.store.findFirst({
      where: {
        organizationId: existing.organizationId,
        code: input.code,
        NOT: { id: storeId },
      },
      select: { id: true },
    });
    if (clash) {
      return { ok: false, status: 409, error: "Store code already in use." };
    }
  }

  try {
    const store = await prisma.store.update({
      where: { id: storeId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        organizationId: true,
      },
    });
    return { ok: true, store };
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { ok: false, status: 409, error: "Store code already in use." };
    }
    return { ok: false, status: 500, error: "Could not update store." };
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: string }).code === "P2002"
  );
}
