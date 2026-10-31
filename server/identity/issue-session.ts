/**
 * Issue an application session JWT for an active user using their current sessionVersion.
 */

import { prisma } from "@/server/db/client";
import { signSessionToken } from "@/lib/auth/session-token";

export async function issueSessionTokenForUser(
  userId: string,
): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, sessionVersion: true },
  });
  if (!user || user.status !== "active") {
    return null;
  }
  return signSessionToken(userId, user.sessionVersion);
}
