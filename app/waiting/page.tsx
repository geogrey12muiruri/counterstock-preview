import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { BrandMark } from "@/components/brand/BrandMark";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { getSessionUser } from "@/lib/auth/get-session";
import {
  listAccessibleStores,
  resolvePostLoginPath,
} from "@/lib/auth/post-login-path";
import { BRAND } from "@/lib/brand";
import { DISPLAY_2, FOCUS_RING } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const brandMarkClassName = "mx-auto";

/**
 * Signed-in user with no accessible stores (e.g. invited operator pending assignment).
 * Organization owners/admins with create rights are redirected to /stores/new.
 */
export default async function WaitingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const stores = await listAccessibleStores(user);
  if (stores.length > 0) redirect("/stores/select");

  const next = await resolvePostLoginPath(user);
  if (next !== "/waiting") redirect(next);

  return (
    <AuthPageShell>
      <div className="mx-auto w-full max-w-xl space-y-10 text-center">
        <BrandMark
          layout="stacked"
          size="lg"
          showTagline
          className={brandMarkClassName}
        />

        <div className="space-y-3">
          <h1 className={cn(DISPLAY_2, "text-white")}>
            Waiting for a store invite
          </h1>
          <p className="mx-auto max-w-md text-sm leading-6 text-[#93A7B8]">
            You&apos;re signed in as{" "}
            <span className="text-[#F2F4F5]">{user.name}</span>. Your organization
            needs to add you to a store before you can work in {BRAND.name}.
          </p>
        </div>

        <div className="space-y-4 border-t border-white/10 pt-6">
          <p className="text-sm text-[#93A7B8]">
            Once you&apos;re added, refresh this page to continue.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link
              href="/waiting"
              className={cn(
                "inline-flex items-center justify-center rounded-md border border-white/20 px-4 py-2.5 text-sm font-semibold text-[#F2F4F5] transition-colors hover:border-white/40 hover:bg-white/5",
                FOCUS_RING,
              )}
            >
              Refresh
            </Link>
            <LogoutButton tone="onDark" />
          </div>
        </div>
      </div>
    </AuthPageShell>
  );
}
