"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/brand/BrandMark";
import { StoreContextBlock } from "@/components/layout/StoreContextBlock";
import { WorkspaceNav } from "@/components/layout/WorkspaceNav";
import { NotificationsButton } from "@/components/layout/header/NotificationsButton";
import { ProfileMenu } from "@/components/layout/header/ProfileMenu";
import { SetupProgressButton } from "@/components/layout/header/SetupProgressButton";
import type { WorkspaceHeaderContext } from "@/components/layout/header/workspace-header-context";
import { HEADER_ICON_BUTTON } from "@/components/layout/header/HeaderPopover";
import {
  WORKSPACE_BRAND_HOME,
  workspaceNavGroupsForRole,
} from "@/lib/navigation/workspace-nav";
import {
  APP_HEADER_CLUSTER,
  APP_MOBILE_HEADER,
  APP_MOBILE_NAV_PANEL,
  APP_SIDEBAR_CONTEXT,
  APP_SIDEBAR_NAV,
  BTN_SIDEBAR_LINK,
  BTN_SIDEBAR_LINK_MUTED,
} from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg
      className="size-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      {open ? (
        <>
          <path d="M6 6l12 12" />
          <path d="M18 6L6 18" />
        </>
      ) : (
        <>
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h16" />
        </>
      )}
    </svg>
  );
}

export function MobileWorkspaceHeader({
  context,
  canManageStore,
}: {
  context: WorkspaceHeaderContext;
  canManageStore: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const groups = workspaceNavGroupsForRole(canManageStore);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="flex shrink-0 flex-col md:hidden">
      <div className={APP_MOBILE_HEADER}>
        <button
          ref={toggleRef}
          type="button"
          className={cn(HEADER_ICON_BUTTON, "-ml-1")}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? "Close navigation" : "Open navigation"}
          onClick={() => setOpen((value) => !value)}
        >
          <MenuIcon open={open} />
        </button>
        <BrandMark
          href={WORKSPACE_BRAND_HOME}
          size="sm"
          className="shrink-0 rounded-sm"
        />
        <div className={cn(APP_HEADER_CLUSTER, "ml-auto shrink-0 gap-1")}>
          <SetupProgressButton checklist={context.checklist} />
          <NotificationsButton />
          <ProfileMenu
            userName={context.userName}
            userEmail={context.userEmail}
            organizationName={context.organizationName}
            organizationRole={context.organizationRole}
          />
        </div>
      </div>

      {open ? (
        <div id={panelId} className={APP_MOBILE_NAV_PANEL}>
          <div className={cn(APP_SIDEBAR_CONTEXT, "mb-2")}>
            <StoreContextBlock
              organizationName={context.organizationName}
              storeName={context.currentStore.name}
              storeCode={context.currentStore.code}
            />
            {context.stores.length > 1 || context.canCreateStore ? (
              <div className="mt-1 flex flex-col gap-1">
                {context.stores.length > 1 ? (
                  <Link href="/stores/select" className={BTN_SIDEBAR_LINK}>
                    Switch store
                  </Link>
                ) : null}
                {context.canCreateStore ? (
                  <Link href="/stores/new" className={BTN_SIDEBAR_LINK_MUTED}>
                    New store
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
          <WorkspaceNav
            groups={groups}
            className={cn(APP_SIDEBAR_NAV, "max-h-none border-t border-border")}
            onNavigate={() => setOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
