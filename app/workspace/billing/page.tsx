import { Suspense } from "react";
import { BillingPanel } from "@/components/billing/BillingPanel";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import { orgRoleCanManageBilling } from "@/lib/tenancy/organization-roles";
import { redirect } from "next/navigation";

export default async function WorkspaceBillingPage() {
  const { user, store } = await requireWorkspaceContext();
  const access = await resolveStoreAccess(user, store.id);
  if (!access || !orgRoleCanManageBilling(access.organizationRole)) {
    redirect("/workspace/overview");
  }

  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <BillingPanel />
    </Suspense>
  );
}
