import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import {
  SESSION_COOKIE,
  verifySessionToken,
} from "@/lib/auth/session-token";
import { isActiveRole } from "@/lib/rbac";
import type { Role, User } from "@prisma/client";

export type SessionUser = Pick<
  User,
  "id" | "email" | "name" | "role" | "image"
>;

/**
 * Resolve current user for RSC / server actions.
 * DB failures return null (app stays up as logged-out).
 *
 * JWT = { userId, sv } only — never role/permissions.
 * SessionUser.role is legacy User.role (non-authoritative, Slice 5).
 * Tenant authorization uses OrganizationMember via canInStore / org context.
 *
 * Slice 1: only `active` users are authenticated.
 * Slice 2: JWT.sv must equal User.sessionVersion.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const decoded = await verifySessionToken(token);
  if (!decoded) return null;

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        image: true,
        status: true,
        sessionVersion: true,
      },
    });
    if (!user || user.status !== "active") {
      return null;
    }
    if (decoded.sv !== user.sessionVersion) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      image: user.image,
    };
  } catch {
    return null;
  }
}

export function isRole(value: string): value is Role {
  return isActiveRole(value);
}
