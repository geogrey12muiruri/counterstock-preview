import type { ReactNode } from "react";
import { PAGE_TITLE } from "@/lib/ui/app-shell-styles";
import { TONE, type Tone } from "@/lib/ui/data-surface-styles";
import { cn } from "@/lib/utils";

type PageIntroProps = {
  title: string;
  /** Short purpose line under the title (page job). */
  description?: string;
  /** One-line situation summary under the title, led by a tone dot. */
  status?: { tone: Tone; text: ReactNode };
  actions?: ReactNode;
};

/** Sized by its own width (`@container`), like the data surfaces below it. */
export function PageIntro({
  title,
  description,
  status,
  actions,
}: PageIntroProps) {
  return (
    <header className="@container">
      <div className="flex flex-col gap-4 @2xl:flex-row @2xl:items-end @2xl:justify-between">
        <div className="min-w-0">
          <h1 className={PAGE_TITLE}>{title}</h1>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              {description}
            </p>
          ) : null}
          {status ? (
            <p className="mt-1.5 flex items-start gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  TONE[status.tone].dot,
                  TONE[status.tone].glow,
                )}
              />
              <span className="min-w-0">{status.text}</span>
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="relative flex flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
