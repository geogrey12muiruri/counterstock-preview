import type { ReactNode } from "react";

/**
 * Scrolling page body for data-surface pages (Overview, Products, …): the
 * heading scrolls with the content instead of being pinned like `PageScaffold`.
 * Relies on AppShell main being a flex column with a bounded height.
 */
export function WorkspacePage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-none min-h-0 flex-1 overflow-y-auto overscroll-contain py-6 sm:py-8">
        <div className="space-y-8">{children}</div>
      </div>
    </div>
  );
}
