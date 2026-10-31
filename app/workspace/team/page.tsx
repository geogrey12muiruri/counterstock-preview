import { TeamTable } from "@/components/stores/TeamTable";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { listStoreMembers } from "@/server/tenancy/store-member-service";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import { orgRoleCanManageTeam } from "@/lib/tenancy/organization-roles";

export default async function WorkspaceTeamPage() {
  const { user, store } = await requireWorkspaceContext();
  const membersResult = await listStoreMembers(user, store.id);
  const members = membersResult.ok ? membersResult.members : [];
  const access = await resolveStoreAccess(user, store.id);
  const canManageTeam = Boolean(
    access && orgRoleCanManageTeam(access.organizationRole),
  );

  return (
    <TeamTable
      storeId={store.id}
      initialMembers={members.map((m) => ({
        userId: m.userId,
        name: m.name,
        email: m.email,
        userRole: m.userRole,
        memberRole: m.memberRole,
      }))}
      canManage={canManageTeam}
      currentUserId={user.id}
    />
  );
}
