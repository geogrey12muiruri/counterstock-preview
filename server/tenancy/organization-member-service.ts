/**
 * Organization membership for seat entitlement demos.
 * Seats = active OrganizationMembers (OWNER included). StoreMember ≠ seat.
 */

import { z } from "zod";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import {
  orgRoleCanManageTeam,
  type OrganizationMemberRoleId,
} from "@/lib/tenancy/organization-roles";
import { requireOrganizationContext } from "@/server/tenancy/organization-context";

export const setMemberStatusBodySchema = z.object({
  status: z.enum(["active", "disabled"]),
});

export type OrganizationMemberRow = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: OrganizationMemberRoleId;
  status: "active" | "disabled";
};

export async function listOrganizationMembersForActor(
  actor: PolicyUser,
): Promise<
  | { ok: true; organizationId: string; members: OrganizationMemberRow[] }
  | { ok: false; status: 403; error: string }
> {
  const orgCtx = await requireOrganizationContext(actor.id);
  if (!orgCtx.ok) {
    return { ok: false, status: 403, error: "No active organization." };
  }
  if (!orgRoleCanManageTeam(orgCtx.context.organizationRole)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const rows = await prisma.organizationMember.findMany({
    where: { organizationId: orgCtx.context.organizationId },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  return {
    ok: true,
    organizationId: orgCtx.context.organizationId,
    members: rows.map((r) => ({
      id: r.id,
      userId: r.user.id,
      name: r.user.name,
      email: r.user.email,
      role: r.role as OrganizationMemberRoleId,
      status: r.status as "active" | "disabled",
    })),
  };
}

/**
 * Disable/enable an OrganizationMember.
 * Disabled members do not consume seats. Cannot disable the sole active OWNER.
 */
export async function setOrganizationMemberStatus(
  actor: PolicyUser,
  targetUserId: string,
  status: "active" | "disabled",
): Promise<
  | { ok: true; member: OrganizationMemberRow }
  | { ok: false; status: 400 | 403 | 404; error: string }
> {
  const orgCtx = await requireOrganizationContext(actor.id);
  if (!orgCtx.ok) {
    return { ok: false, status: 403, error: "No active organization." };
  }
  if (!orgRoleCanManageTeam(orgCtx.context.organizationRole)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  const organizationId = orgCtx.context.organizationId;

  const target = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: { organizationId, userId: targetUserId },
    },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });
  if (!target) {
    return { ok: false, status: 404, error: "Member not found." };
  }

  if (status === "disabled" && target.role === "OWNER") {
    const activeOwners = await prisma.organizationMember.count({
      where: {
        organizationId,
        role: "OWNER",
        status: "active",
      },
    });
    if (activeOwners <= 1 && target.status === "active") {
      return {
        ok: false,
        status: 400,
        error: "Cannot disable the only active organization owner.",
      };
    }
  }

  if (targetUserId === actor.id && status === "disabled") {
    return {
      ok: false,
      status: 400,
      error: "You cannot disable your own membership.",
    };
  }

  const updated = await prisma.organizationMember.update({
    where: { id: target.id },
    data: { status },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  return {
    ok: true,
    member: {
      id: updated.id,
      userId: updated.user.id,
      name: updated.user.name,
      email: updated.user.email,
      role: updated.role as OrganizationMemberRoleId,
      status: updated.status as "active" | "disabled",
    },
  };
}
