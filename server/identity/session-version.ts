/**
 * Slice 2 — atomic session invalidation via User.sessionVersion.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Atomically increment User.sessionVersion.
 * All JWTs minted with the previous version become invalid at getSessionUser.
 */
export async function bumpSessionVersion(
  userId: string,
  db: Db = prisma,
): Promise<number> {
  const updated = await db.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  return updated.sessionVersion;
}

/**
 * Disable account and invalidate all sessions in one update.
 * No admin UI in Slice 2 — call from future/admin paths or tests.
 */
export async function disableUserAccount(
  userId: string,
): Promise<{ ok: true; sessionVersion: number } | { ok: false; status: 404 }> {
  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        status: "disabled",
        sessionVersion: { increment: 1 },
      },
      select: { sessionVersion: true },
    });
    return { ok: true, sessionVersion: updated.sessionVersion };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: string }).code === "P2025"
    ) {
      return { ok: false, status: 404 };
    }
    throw error;
  }
}
