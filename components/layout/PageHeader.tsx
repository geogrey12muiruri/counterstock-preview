import type { ReactNode } from "react";
import {
  PAGE_DESCRIPTION,
  PAGE_HEADER,
  PAGE_TITLE,
} from "@/lib/ui/app-shell-styles";

type PageHeaderProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
};

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className={PAGE_HEADER}>
      <div className="min-w-0">
        <h1 className={PAGE_TITLE}>{title}</h1>
        {description ? <p className={PAGE_DESCRIPTION}>{description}</p> : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
