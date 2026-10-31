import { prisma } from "@/server/db/client";
import type { IdentityProvider } from "@prisma/client";

export async function listUserIdentities(userId: string): Promise<
  Array<{
    provider: IdentityProvider;
    providerEmail: string | null;
    createdAt: Date;
  }>
> {
  return prisma.userIdentity.findMany({
    where: { userId },
    select: {
      provider: true,
      providerEmail: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function userHasGoogleIdentity(userId: string): Promise<boolean> {
  const row = await prisma.userIdentity.findFirst({
    where: { userId, provider: "google" },
    select: { id: true },
  });
  return row != null;
}
