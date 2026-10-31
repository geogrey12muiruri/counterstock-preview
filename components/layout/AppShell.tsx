import type { ReactNode } from "react";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { MobileWorkspaceHeader } from "@/components/layout/MobileWorkspaceHeader";
import { WorkspaceTopBar } from "@/components/layout/header/WorkspaceTopBar";
import type { WorkspaceHeaderContext } from "@/components/layout/header/workspace-header-context";
import {
  APP_MAIN,
  APP_MAIN_INNER,
  APP_SHELL_ROOT,
} from "@/lib/ui/app-shell-styles";

type AppShellProps = {
  header: WorkspaceHeaderContext;
  canManageStore: boolean;
  children: ReactNode;
};

export function AppShell({ header, canManageStore, children }: AppShellProps) {
  return (
    <div className={APP_SHELL_ROOT} data-app-shell>
      <AppSidebar canManageStore={canManageStore} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <WorkspaceTopBar context={header} />
        <MobileWorkspaceHeader
          context={header}
          canManageStore={canManageStore}
        />
        <div className={APP_MAIN}>
          <div className={APP_MAIN_INNER}>{children}</div>
        </div>
      </div>
    </div>
  );
}
