import { redirect } from "next/navigation";
import { StoreSettingsForm } from "@/components/stores/StoreSettingsForm";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { prisma } from "@/server/db/client";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import { orgRoleCanManageTeam } from "@/lib/tenancy/organization-roles";

export default async function WorkspaceSettingsPage() {
  const { user, store } = await requireWorkspaceContext();
  const access = await resolveStoreAccess(user, store.id);
  if (!access || !orgRoleCanManageTeam(access.organizationRole)) {
    redirect("/workspace/overview");
  }

  const row = await prisma.store.findUnique({
    where: { id: store.id },
    select: { id: true, name: true, code: true, status: true },
  });
  if (!row) redirect("/stores/select");

  return (
    <StoreSettingsForm
      storeId={row.id}
      initialName={row.name}
      initialCode={row.code}
      initialStatus={row.status}
    />
  );
}
