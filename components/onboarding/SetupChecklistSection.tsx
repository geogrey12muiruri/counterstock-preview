import type { ReactNode } from "react";
import { SetupChecklistCard } from "@/components/onboarding/SetupChecklistCard";
import type { StoreSetupChecklist } from "@/server/onboarding/setup-checklist";

/**
 * Render the setup checklist only when the location is incomplete.
 * Empty when all steps are done — pages stay clean without a conditional at
 * every call site.
 */
export function SetupChecklistSection({
  checklist,
  compact = false,
}: {
  checklist: StoreSetupChecklist;
  compact?: boolean;
}): ReactNode {
  if (checklist.allDone) return null;
  return <SetupChecklistCard checklist={checklist} compact={compact} />;
}