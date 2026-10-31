import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type PageScaffoldProps = {
  /** Pinned title row (usually `<PageHeader />`). Stays visible while body scrolls. */
  header: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * Workspace page chrome: fixed header band + scrollable body.
 * Relies on AppShell main being `overflow-hidden` + flex column height.
 */
export function PageScaffold({
  header,
  children,
  className,
}: PageScaffoldProps) {
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div className="shrink-0 border-b border-border bg-surface-page pb-4 pt-5 sm:pt-6">
        {header}
      </div>
      <div className="scrollbar-none min-h-0 flex-1 overflow-y-auto overscroll-contain py-5 sm:py-6">
        {children}
      </div>
    </div>
  );
}
