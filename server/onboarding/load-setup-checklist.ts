import { getStoreSetupChecklist } from "@/server/onboarding/setup-checklist";
import type { StoreSetupChecklist } from "@/server/onboarding/setup-checklist";

/**
 * Fetch the setup checklist for the current workspace store.
 *
 * Thin wrapper so page files share one import path and one caching intent.
 * No persistence — resume derives from live domain state.
 */
export async function loadStoreSetupChecklist(
  storeId: string,
): Promise<StoreSetupChecklist> {
  return getStoreSetupChecklist(storeId);
}

export type { StoreSetupChecklist };