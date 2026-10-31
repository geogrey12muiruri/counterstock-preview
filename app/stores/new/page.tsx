import { redirect } from "next/navigation";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { BrandMark } from "@/components/brand/BrandMark";
import { CreateStoreForm } from "@/components/stores/CreateStoreForm";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { getSessionUser } from "@/lib/auth/get-session";
import { listAccessibleStores } from "@/lib/auth/post-login-path";
import { prisma } from "@/server/db/client";
import {
  orgRoleCanCreateStore,
  type OrganizationMemberRoleId,
} from "@/lib/tenancy/organization-roles";
import {
  entitlementsForSubscription,
  type BillingPlanId,
} from "@/lib/billing/plans";
import { DISPLAY_2 } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const brandMarkClassName = "mx-auto";

export default async function CreateStorePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const memberships = await prisma.organizationMember.findMany({
    where: {
      userId: user.id,
      status: "active",
      organization: { status: "active" },
    },
    include: {
      organization: {
        select: {
          subscription: { select: { plan: true, status: true } },
        },
      },
    },
  });

  const creatable = memberships.filter((m) =>
    orgRoleCanCreateStore(m.role as OrganizationMemberRoleId),
  );
  if (creatable.length === 0) {
    redirect("/waiting");
  }

  const stores = await listAccessibleStores(user);
  const sub = creatable[0]!.organization.subscription;
  const caps = entitlementsForSubscription(
    (sub?.plan ?? "free") as BillingPlanId,
    sub?.status ?? "active",
  );
  const isFirstStore = stores.length === 0;

  return (
    <AuthPageShell>
      <div className="mx-auto w-full max-w-lg space-y-8">
        <div className="text-center">
          <BrandMark
            layout="stacked"
            size="md"
            showTagline={false}
            className={brandMarkClassName}
          />
          <h1 className={cn(DISPLAY_2, "mt-6 text-white")}>
            {isFirstStore ? "Set up your first location" : "Add a location"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-[#93A7B8]">
            {isFirstStore
              ? caps.maxStores == null
                ? "A location is where you track stock — your shop, warehouse, or main office."
                : `Your plan includes ${caps.maxStores} location and ${caps.maxSeats} team seats.`
              : "Each location has its own warehouses, stock, and team."}
          </p>
        </div>
        <CreateStoreForm />
        <div className="flex justify-center">
          <LogoutButton tone="onDark" />
        </div>
      </div>
    </AuthPageShell>
  );
}
