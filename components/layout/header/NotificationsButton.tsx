"use client";

import { BellIcon } from "@/components/layout/header/HeaderIcons";
import {
  HEADER_ICON_BUTTON,
  HeaderPopover,
} from "@/components/layout/header/HeaderPopover";

export function NotificationsButton() {
  return (
    <HeaderPopover
      label="Notifications"
      triggerClassName={HEADER_ICON_BUTTON}
      trigger={() => <BellIcon className="size-[18px]" />}
    >
      {() => (
        <div>
          <div className="flex items-center justify-between px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
          </div>
          <div className="flex flex-col items-center gap-2 border-t border-white/[0.06] px-6 py-9 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-[#0B4A73]/40 text-[#8CC4EA] ring-1 ring-[#2B7AB0]/30">
              <BellIcon className="size-[18px]" />
            </span>
            <p className="text-sm font-medium">You&apos;re all caught up</p>
            <p className="text-xs text-muted-foreground">
              Stock alerts and order updates will show up here.
            </p>
          </div>
        </div>
      )}
    </HeaderPopover>
  );
}
