import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { resolveOnboardingState } from "@/server/onboarding/onboarding-eligibility";
import { setOnboardingStockSkipped } from "@/server/onboarding/stock-step";

/**
 * POST /api/onboarding/stock-skip
 *
 * Marks the stock interstitial as addressed without recording opening stock.
 * Routing signal only — does not change inventory.
 */
export async function POST() {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const state = await resolveOnboardingState(gate.user);
  if (state.kind !== "complete") {
    return NextResponse.json(
      { error: "Finish adding a product before skipping stock setup." },
      { status: 409 },
    );
  }

  await setOnboardingStockSkipped(state.organizationId);
  return NextResponse.json({ ok: true });
}
