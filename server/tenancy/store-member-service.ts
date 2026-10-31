import { z } from "zod";
import { prisma } from "@/server/db/client";
import { isStaffRole, type PolicyUser } from "@/lib/rbac";
import { canInStore, resolveStoreAccess } from "@/server/tenancy/store-access";
import { orgRoleCanManageTeam } from "@/lib/tenancy/organization-roles";
import { checkEntitlement } from "@/server/billing/entitlements";

export const assignMemberBodySchema = z.object({
  email: z.string().trim().email().max(255),
  memberRole: z.enum(["owner", "operator"]).default("operator"),
});

export const updateMemberBodySchema = z.object({
  memberRole: z.enum(["owner", "operator"]),
});

export type AssignMemberBody = z.infer<typeof assignMemberBodySchema>;
export type UpdateMemberBody = z.infer<typeof updateMemberBodySchema>;

export type StoreMemberRow = {
  userId: string;
  name: string;
  email: string;
  userRole: string;
  memberRole: "owner" | "operator";
  createdAt: Date;
};

/** Pure — who may be added as a store member in the current product scope. */
export function canAssignAsStoreMember(
  targetRole: string | null | undefined,
): boolean {
  return isStaffRole(targetRole);
}

type OwnerGuardMember = { userId: string; memberRole: string };

/**
 * Pure — legacy StoreMember.memberRole labels only (not org authority).
 */
export function wouldLeaveStoreWithoutOwner(
  members: OwnerGuardMember[],
  targetUserId: string,
  action: "remove" | "demote",
): boolean {
  const owners = members.filter((m) => m.memberRole === "owner");
  const target = members.find((m) => m.userId === targetUserId);
  if (!target || target.memberRole !== "owner") return false;
  if (action === "remove" || action === "demote") {
    return owners.length <= 1;
  }
  return false;
}

export async function listStoreMembers(
  actor: PolicyUser,
  storeId: string,
): Promise<
  | { ok: true; members: StoreMemberRow[] }
  | { ok: false; status: 403; error: string }
> {
  if (!(await canInStore(actor, "stores.switch", storeId))) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const rows = await prisma.storeMember.findMany({
    where: { storeId },
    orderBy: [{ memberRole: "asc" }, { createdAt: "asc" }],
    include: {
      user: { select: { id: true, name: true, email: true, role: true } },
    },
  });

  return {
    ok: true,
    members: rows.map((r) => ({
      userId: r.user.id,
      name: r.user.name,
      email: r.user.email,
      userRole: r.user.role,
      memberRole: r.memberRole,
      createdAt: r.createdAt,
    })),
  };
}

/**
 * Org OWNER/ADMIN assigns a registered user to a store.
 * Ensures target has active OrganizationMember for the store's organization.
 */
export async function assignStoreMember(
  actor: PolicyUser,
  storeId: string,
  input: AssignMemberBody,
): Promise<
  | { ok: true; member: StoreMemberRow }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string }
> {
  const access = await resolveStoreAccess(actor, storeId);
  if (!access || !orgRoleCanManageTeam(access.organizationRole)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: {
      id: true,
      organizationId: true,
    },
  });
  if (!store) {
    return { ok: false, status: 404, error: "Store not found." };
  }

  const target = await prisma.user.findUnique({
    where: { email: input.email.toLowerCase() },
    select: { id: true, name: true, email: true, role: true },
  });
  if (!target) {
    return {
      ok: false,
      status: 404,
      error: "No account found with that email. They must register first.",
    };
  }

  if (!canAssignAsStoreMember(target.role)) {
    return {
      ok: false,
      status: 400,
      error: "Only admin or operator accounts can be added to a store.",
    };
  }

  const existingOrgMember = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: store.organizationId,
        userId: target.id,
      },
    },
  });

  if (!existingOrgMember) {
    // Seats = active OrganizationMembers (OWNER included). StoreMember ≠ seat.
    const seatGate = await checkEntitlement(
      store.organizationId,
      "add_organization_member",
    );
    if (!seatGate.ok) {
      return { ok: false, status: 403, error: seatGate.error };
    }

    await prisma.organizationMember.create({
      data: {
        organizationId: store.organizationId,
        userId: target.id,
        role: "OPERATOR",
        status: "active",
      },
    });
  } else if (existingOrgMember.status !== "active") {
    return {
      ok: false,
      status: 403,
      error: "This user is disabled in the organization.",
    };
  }

  const existing = await prisma.storeMember.findUnique({
    where: {
      storeId_userId: { storeId, userId: target.id },
    },
  });
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: "This user is already a member of this store.",
    };
  }

  const memberRole =
    input.memberRole === "owner" &&
    orgRoleCanManageTeam(access.organizationRole)
      ? "owner"
      : "operator";

  const created = await prisma.storeMember.create({
    data: {
      storeId,
      userId: target.id,
      memberRole,
    },
    include: {
      user: { select: { id: true, name: true, email: true, role: true } },
    },
  });

  return {
    ok: true,
    member: {
      userId: created.user.id,
      name: created.user.name,
      email: created.user.email,
      userRole: created.user.role,
      memberRole: created.memberRole,
      createdAt: created.createdAt,
    },
  };
}

export async function removeStoreMember(
  actor: PolicyUser,
  storeId: string,
  targetUserId: string,
): Promise<
  | { ok: true }
  | { ok: false; status: 400 | 403 | 404; error: string }
> {
  const access = await resolveStoreAccess(actor, storeId);
  if (!access || !orgRoleCanManageTeam(access.organizationRole)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  if (targetUserId === actor.id) {
    return {
      ok: false,
      status: 400,
      error: "You cannot remove yourself from the store.",
    };
  }

  const members = await prisma.storeMember.findMany({
    where: { storeId },
    select: { userId: true, memberRole: true, id: true },
  });
  const existing = members.find((m) => m.userId === targetUserId);
  if (!existing) {
    return { ok: false, status: 404, error: "Member not found." };
  }

  if (wouldLeaveStoreWithoutOwner(members, targetUserId, "remove")) {
    return {
      ok: false,
      status: 400,
      error:
        "Cannot remove the last owner. Promote another member to owner first.",
    };
  }

  await prisma.storeMember.delete({
    where: { id: existing.id },
  });

  return { ok: true };
}

export async function updateStoreMember(
  actor: PolicyUser,
  storeId: string,
  targetUserId: string,
  input: UpdateMemberBody,
): Promise<
  | { ok: true; member: StoreMemberRow }
  | { ok: false; status: 400 | 403 | 404; error: string }
> {
  const access = await resolveStoreAccess(actor, storeId);
  if (!access || !orgRoleCanManageTeam(access.organizationRole)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  if (
    input.memberRole === "owner" &&
    !orgRoleCanManageTeam(access.organizationRole)
  ) {
    return {
      ok: false,
      status: 403,
      error: "Only organization owners or admins can grant store owner labels.",
    };
  }

  const members = await prisma.storeMember.findMany({
    where: { storeId },
    select: { id: true, userId: true, memberRole: true },
  });
  const existing = members.find((m) => m.userId === targetUserId);
  if (!existing) {
    return { ok: false, status: 404, error: "Member not found." };
  }

  if (existing.memberRole === input.memberRole) {
    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!user) {
      return { ok: false, status: 404, error: "Member not found." };
    }
    return {
      ok: true,
      member: {
        userId: user.id,
        name: user.name,
        email: user.email,
        userRole: user.role,
        memberRole: existing.memberRole,
        createdAt: new Date(),
      },
    };
  }

  if (
    input.memberRole === "operator" &&
    wouldLeaveStoreWithoutOwner(members, targetUserId, "demote")
  ) {
    return {
      ok: false,
      status: 400,
      error:
        "Cannot demote the last owner. Promote another member to owner first.",
    };
  }

  const updated = await prisma.storeMember.update({
    where: { id: existing.id },
    data: { memberRole: input.memberRole },
    include: {
      user: { select: { id: true, name: true, email: true, role: true } },
    },
  });

  return {
    ok: true,
    member: {
      userId: updated.user.id,
      name: updated.user.name,
      email: updated.user.email,
      userRole: updated.user.role,
      memberRole: updated.memberRole,
      createdAt: updated.createdAt,
    },
  };
}
