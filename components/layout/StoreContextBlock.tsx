import { cn } from "@/lib/utils";

type StoreContextBlockProps = {
  organizationName?: string | null;
  organizationRole?: string | null;
  storeName: string;
  storeCode: string | null;
  className?: string;
  /** Compact single-line variant for mobile header. */
  compact?: boolean;
};

/**
 * Active organization + store chrome — display only. Authorization remains server-side.
 */
export function StoreContextBlock({
  organizationName,
  organizationRole,
  storeName,
  storeCode,
  className,
  compact = false,
}: StoreContextBlockProps) {
  if (compact) {
    return (
      <div className={cn("min-w-0 flex-1", className)}>
        {organizationName ? (
          <>
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Organization
            </p>
            <p className="truncate text-xs font-medium text-foreground">
              {organizationName}
              {organizationRole ? (
                <span className="text-muted-foreground">
                  {" "}
                  · {organizationRole}
                </span>
              ) : null}
            </p>
          </>
        ) : null}
        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-primary">
          Active store
        </p>
        <p className="truncate text-sm font-semibold tracking-tight text-foreground">
          {storeName}
        </p>
        {storeCode ? (
          <p className="truncate text-xs text-muted-foreground">{storeCode}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn(className)}>
      {organizationName ? (
        <>
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Organization
          </p>
          <p className="mt-0.5 truncate text-xs font-medium text-foreground">
            {organizationName}
            {organizationRole ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {organizationRole}
              </span>
            ) : null}
          </p>
        </>
      ) : null}
      <p
        className={cn(
          "text-[10px] font-semibold uppercase tracking-[0.12em] text-primary",
          organizationName ? "mt-2" : undefined,
        )}
      >
        Active store
      </p>
      <p className="mt-1 truncate text-sm font-semibold tracking-tight text-foreground">
        {storeName}
      </p>
      {storeCode ? (
        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
          {storeCode}
        </p>
      ) : null}
    </div>
  );
}
