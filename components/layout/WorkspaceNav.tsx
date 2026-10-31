"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  isWorkspaceNavActive,
  type WorkspaceNavGroup,
} from "@/lib/navigation/workspace-nav";
import {
  APP_NAV_GROUP,
  APP_NAV_GROUP_LABEL,
  APP_NAV_GROUP_SECTION,
  APP_NAV_LINK,
  APP_NAV_LINK_ACTIVE,
} from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

type WorkspaceNavProps = {
  groups: WorkspaceNavGroup[];
  /** Called after a nav link is activated (e.g. close mobile menu). */
  onNavigate?: () => void;
  className?: string;
};

const navIconPaths: Record<string, string> = {
  Overview: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  Products: "m21 16-9 5-9-5V8l9-5 9 5v8Z M3 8l9 5 9-5 M12 13v8",
  Categories:
    "m20.59 13.41-7.17 7.17a2 2 0 0 1-2.83 0L3.42 13.41a2 2 0 0 1 0-2.83l7.16-7.16a2 2 0 0 1 2.83 0l7.18 7.16a2 2 0 0 1 0 2.83Z M7.5 7.5h.01",
  Inventory: "M3 3h18v18H3z M3 9h18 M9 21V9",
  Transfers:
    "m17 1 4 4-4 4 M21 5H7a4 4 0 0 0 0 8h2 M7 23l-4-4 4-4 M3 19h14a4 4 0 0 0 0-8h-2",
  Warehouses: "M3 21V9l9-6 9 6v12 M3 21h18 M7 21v-6h4v6 M15 21v-6h2v6",
  Till: "M4 4h16v4H4zM4 10h4v10H4zM10 10h10v10H10z",
  Orders: "M6 2h9l3 3v17H6z M15 2v4h4 M9 13h6 M9 17h4",
  Customers:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  Purchasing: "M6 2h12v20H6z M9 6h6 M9 10h6 M9 14h3",
  Suppliers: "M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-6h6v6",
  Team: "M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M21 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  Settings:
    "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.7 1.7-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V20h-2.4v-.2a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-1.7-1.7.06-.06A1.7 1.7 0 0 0 8.46 15a1.7 1.7 0 0 0-1.56-1.03h-.2v-2.4h.2A1.7 1.7 0 0 0 8.46 10a1.7 1.7 0 0 0-.34-1.88l-.06-.06 1.7-1.7.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 12.73 5.2V5h2.4v.2a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 1.7 1.7-.06.06A1.7 1.7 0 0 0 19.4 10c.25.62.86 1.03 1.56 1.03h.2v2.4h-.2A1.7 1.7 0 0 0 19.4 15Z",
};

function NavIcon({ label, active }: { label: string; active: boolean }) {
  return (
    <svg
      className={cn(
        "size-4 shrink-0",
        active ? "text-primary" : "text-muted-foreground/80",
      )}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={navIconPaths[label] ?? navIconPaths.Overview} />
    </svg>
  );
}

export function WorkspaceNav({
  groups,
  onNavigate,
  className,
}: WorkspaceNavProps) {
  const pathname = usePathname();

  return (
    <nav className={cn(className)} aria-label="Workspace">
      {groups.map((group) => {
        const labeled = Boolean(group.label);

        return (
          <div
            key={group.id}
            className={labeled ? APP_NAV_GROUP_SECTION : APP_NAV_GROUP}
          >
            {group.label ? (
              <p className={APP_NAV_GROUP_LABEL}>{group.label}</p>
            ) : null}
            <div>
              {group.items.map((item) => {
                const active = isWorkspaceNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(APP_NAV_LINK, active && APP_NAV_LINK_ACTIVE)}
                    aria-current={active ? "page" : undefined}
                    {...(onNavigate ? { onClick: onNavigate } : {})}
                  >
                    <NavIcon label={item.label} active={active} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
