import { cn } from "@/lib/utils";
import { resolveStatus } from "@/lib/ui/status";

type StatusBadgeProps = {
  /** Domain or UI status string (e.g. DRAFT, ok, active). */
  status: string;
  /** Override label; defaults to centralized humanized label. */
  label?: string;
  className?: string;
};

/**
 * Text + semantic chrome for operational state.
 * Color reinforces the label — never replaces it.
 */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const resolved = resolveStatus(status);
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center rounded-sm border px-2 py-0.5 text-xs font-medium",
        resolved.className,
        className,
      )}
    >
      <span className="truncate">{label ?? resolved.label}</span>
    </span>
  );
}
