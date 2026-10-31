"use client";

import { BrandMark } from "@/components/brand/BrandMark";
import { WorkspaceNav } from "@/components/layout/WorkspaceNav";
import {
  WORKSPACE_BRAND_HOME,
  workspaceNavGroupsForRole,
} from "@/lib/navigation/workspace-nav";
import {
  APP_SIDEBAR,
  APP_SIDEBAR_BRAND,
  APP_SIDEBAR_NAV,
} from "@/lib/ui/app-shell-styles";

export function AppSidebar({ canManageStore }: { canManageStore: boolean }) {
  const groups = workspaceNavGroupsForRole(canManageStore);

  return (
    <aside className={APP_SIDEBAR} aria-label="Workspace sidebar">
      <div className={APP_SIDEBAR_BRAND}>
        <BrandMark
          href={WORKSPACE_BRAND_HOME}
          size="sm"
          className="rounded-sm"
        />
      </div>

      <WorkspaceNav groups={groups} className={APP_SIDEBAR_NAV} />
    </aside>
  );
}
