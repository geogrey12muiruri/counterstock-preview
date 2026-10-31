import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type FlashTone = "success" | "warning" | "danger" | "info";

type FlashMessageProps = {
  tone: FlashTone;
  children: ReactNode;
  className?: string;
  /** Errors requiring attention use alert; routine feedback uses status. */
  role?: "status" | "alert";
};

const TONE_CLASS: Record<FlashTone, string> = {
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-danger/30 bg-danger/10 text-danger",
  info: "border-info/30 bg-info/10 text-info",
};

/**
 * Inline feedback strip using semantic tokens.
 */
export function FlashMessage({
  tone,
  children,
  className,
  role,
}: FlashMessageProps) {
  const resolvedRole =
    role ?? (tone === "danger" ? "alert" : "status");

  return (
    <p
      role={resolvedRole}
      className={cn(
        "rounded-sm border px-3 py-2 text-sm",
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </p>
  );
}
