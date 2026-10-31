import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { getOrganizationBilling } from "@/server/billing/entitlements";
import { PLAN_ENTITLEMENTS } from "@/lib/billing/plans";
import { requireOrganizationContext } from "@/server/tenancy/organization-context";

/** GET /api/billing/me — current Organization subscription + entitlement usage. */
export async function GET(_request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const orgCtx = await requireOrganizationContext(gate.user.id);
  if (!orgCtx.ok) {
    return NextResponse.json(
      { error: "No active organization." },
      { status: 403 },
    );
  }

  const billing = await getOrganizationBilling(orgCtx.context.organizationId);
  if (!billing) {
    return NextResponse.json({ error: "Organization not found." }, { status: 404 });
  }

  const entitlements = PLAN_ENTITLEMENTS[billing.effectivePlan];

  return NextResponse.json({
    organizationId: billing.organizationId,
    organizationName: billing.organizationName,
    plan: billing.plan,
    effectivePlan: billing.effectivePlan,
    label: entitlements.label,
    subscriptionStatus: billing.subscriptionStatus,
    stripeConfigured: billing.stripeConfigured,
    usage: {
      storeCount: billing.storeCount,
      maxStores: billing.maxStores,
      seatCount: billing.seatCount,
      maxSeats: billing.maxSeats,
    },
  });
}
