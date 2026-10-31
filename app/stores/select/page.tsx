import { redirect } from "next/navigation";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { BrandMark } from "@/components/brand/BrandMark";
import { StoreSelectList } from "@/components/stores/StoreSelectList";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { getSessionUser } from "@/lib/auth/get-session";
import {
  listAccessibleStores,
  resolvePostLoginPath,
} from "@/lib/auth/post-login-path";
import Link from "next/link";
import { prisma } from "@/server/db/client";

export default async function SelectStorePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const stores = await listAccessibleStores(user);
  if (stores.length === 0) {
    redirect(await resolvePostLoginPath(user));
  }
  if (stores.length === 1) {
    redirect("/workspace");
  }

  const canCreate = await prisma.organizationMember.findFirst({
    where: {
      userId: user.id,
      status: "active",
      organization: { status: "active" },
      role: { in: ["OWNER", "ADMIN"] },
    },
    select: { id: true },
  });

  return (
    <AuthPageShell>
      <div className="mx-auto w-full max-w-lg space-y-8">
        <div className="text-center">
          <BrandMark layout="stacked" size="md" showTagline={false} />
          <h1 className="mt-6 text-2xl font-semibold tracking-tight text-foreground">
            Select your store
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Warehouse operations run inside one store at a time.
          </p>
        </div>
        <StoreSelectList stores={stores} />
        {canCreate ? (
          <p className="text-center text-sm text-muted-foreground">
            <Link
              href="/stores/new"
              className="text-primary underline-offset-2 hover:underline"
            >
              Create another store
            </Link>
          </p>
        ) : null}
        <div className="flex justify-center">
          <LogoutButton tone="onDark" />
        </div>
      </div>
    </AuthPageShell>
  );
}
