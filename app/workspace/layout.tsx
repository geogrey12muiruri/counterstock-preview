import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import {
  orgRoleCanCreateStore,
  orgRoleCanManageTeam,
} from "@/lib/tenancy/organization-roles";
import { loadStoreSetupChecklist } from "@/server/onboarding/load-setup-checklist";
import { prisma } from "@/server/db/client";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { user, store, stores } = await requireWorkspaceContext();
  const [access, checklist] = await Promise.all([
    resolveStoreAccess(user, store.id),
    loadStoreSetupChecklist(store.id),
  ]);
  const canManageStore = Boolean(
    access && orgRoleCanManageTeam(access.organizationRole),
  );
  const canCreateStore = Boolean(
    access && orgRoleCanCreateStore(access.organizationRole),
  );

  const org = access
    ? await prisma.organization.findUnique({
        where: { id: access.organizationId },
        select: { name: true },
      })
    : null;

  return (
    <AppShell
      canManageStore={canManageStore}
      header={{
        organizationName: org?.name ?? "Organization",
        organizationRole: access?.organizationRole ?? "OPERATOR",
        userName: user.name,
        userEmail: user.email,
        currentStore: { id: store.id, name: store.name, code: store.code },
        stores: stores.map(({ id, name, code }) => ({ id, name, code })),
        canCreateStore,
        checklist,
      }}
    >
      {children}
    </AppShell>
  );
}
