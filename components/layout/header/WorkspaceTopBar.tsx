import { NotificationsButton } from "@/components/layout/header/NotificationsButton";
import { ProfileMenu } from "@/components/layout/header/ProfileMenu";
import { SetupProgressButton } from "@/components/layout/header/SetupProgressButton";
import { StoreSwitcher } from "@/components/layout/header/StoreSwitcher";
import type { WorkspaceHeaderContext } from "@/components/layout/header/workspace-header-context";
import {
  APP_HEADER_CLUSTER,
  APP_TOP_BAR,
  APP_TOP_BAR_INNER,
} from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

export function WorkspaceTopBar({
  context,
}: {
  context: WorkspaceHeaderContext;
}) {
  return (
    <header className={APP_TOP_BAR}>
      <div className={APP_TOP_BAR_INNER}>
        <div className={cn(APP_HEADER_CLUSTER, "-ml-1")}>
          <StoreSwitcher
            organizationName={context.organizationName}
            currentStore={context.currentStore}
            stores={context.stores}
            canCreateStore={context.canCreateStore}
          />
        </div>
        <div className={cn(APP_HEADER_CLUSTER, "ml-auto shrink-0 gap-1.5")}>
          <SetupProgressButton checklist={context.checklist} />
          <NotificationsButton />
          <span aria-hidden className="mx-2 h-6 w-px bg-white/[0.08]" />
          <ProfileMenu
            userName={context.userName}
            userEmail={context.userEmail}
            organizationName={context.organizationName}
            organizationRole={context.organizationRole}
          />
        </div>
      </div>
    </header>
  );
}
