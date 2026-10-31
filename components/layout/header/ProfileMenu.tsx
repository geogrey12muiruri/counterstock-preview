"use client";

import Link from "next/link";
import { LogoutButton } from "@/components/auth/LogoutButton";
import {
  ChevronDownIcon,
  UserIcon,
} from "@/components/layout/header/HeaderIcons";
import { HeaderPopover } from "@/components/layout/header/HeaderPopover";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

function roleLabel(role: string): string {
  return role.charAt(0) + role.slice(1).toLowerCase();
}

function Avatar({ name, size = "sm" }: { name: string; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={
        size === "md"
          ? "grid size-10 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,#0B4A73,#003153)] text-sm font-semibold text-white ring-1 ring-white/15"
          : "grid size-8 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,#0B4A73,#003153)] text-xs font-semibold text-white ring-1 ring-white/15"
      }
    >
      {initials(name)}
    </span>
  );
}

const MENU_ITEM =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground transition hover:bg-white/[0.05]";

export function ProfileMenu({
  userName,
  userEmail,
  organizationName,
  organizationRole,
}: {
  userName: string;
  userEmail: string;
  organizationName: string;
  organizationRole: string;
}) {
  return (
    <HeaderPopover
      label="Account menu"
      panelClassName="w-[min(17rem,calc(100vw-1.5rem))]"
      triggerClassName="flex items-center gap-2.5 rounded-full p-0.5 pr-0.5 text-left transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8CC4EA]/60 aria-expanded:bg-white/[0.08] lg:pr-2.5"
      trigger={() => (
        <>
          <Avatar name={userName} />
          <span className="hidden min-w-0 lg:block">
            <span className="block max-w-[10rem] truncate text-sm font-medium leading-tight text-foreground">
              {userName}
            </span>
            <span className="block text-[11px] leading-tight text-muted-foreground">
              {roleLabel(organizationRole)}
            </span>
          </span>
          <ChevronDownIcon className="hidden size-3.5 text-muted-foreground lg:block" />
        </>
      )}
    >
      {(close) => (
        <div>
          <div className="flex items-center gap-3 px-4 py-4">
            <Avatar name={userName} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{userName}</p>
              <p className="truncate text-xs text-muted-foreground">
                {userEmail}
              </p>
            </div>
          </div>
          <div className="border-t border-white/[0.06] px-4 py-2.5 text-xs text-muted-foreground">
            <span className="text-foreground">{organizationName}</span>
            {" · "}
            {roleLabel(organizationRole)}
          </div>
          <div className="border-t border-white/[0.06] p-1.5">
            <Link
              href="/workspace/account"
              onClick={close}
              className={MENU_ITEM}
            >
              <UserIcon className="size-4 text-muted-foreground" />
              Your account
            </Link>
            <LogoutButton
              tone="onDark"
              className="w-full justify-start rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-sm font-normal text-[#F59AAA] hover:bg-rose-500/10"
            />
          </div>
        </div>
      )}
    </HeaderPopover>
  );
}
