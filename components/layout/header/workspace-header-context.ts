import type { StoreSetupChecklist } from "@/server/onboarding/setup-checklist";

export type WorkspaceHeaderContext = {
  organizationName: string;
  organizationRole: string;
  userName: string;
  userEmail: string;
  currentStore: { id: string; name: string; code: string | null };
  stores: Array<{ id: string; name: string; code: string | null }>;
  canCreateStore: boolean;
  checklist: StoreSetupChecklist;
};
