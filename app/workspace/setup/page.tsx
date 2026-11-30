import { redirect } from "next/navigation";
import { SetupAgentWizard } from "@/components/setup-agent/SetupAgentWizard";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import { orgRoleCanCreateStore } from "@/lib/tenancy/organization-roles";
import { prisma } from "@/server/db/client";

export default async function WorkspaceSetupAgentPage() {
  const { user, store } = await requireWorkspaceContext();
  const access = await resolveStoreAccess(user, store.id);
  if (!access || !orgRoleCanCreateStore(access.organizationRole)) {
    redirect("/workspace/overview");
  }

  const org = await prisma.organization.findUnique({
    where: { id: access.organizationId },
    select: {
      name: true,
      stores: { select: { id: true, name: true }, orderBy: { name: "asc" } },
    },
  });
  if (!org) redirect("/workspace/overview");

  return (
    <SetupAgentWizard
      organizationName={org.name}
      existingStores={org.stores}
    />
  );
}
