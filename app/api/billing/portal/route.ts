import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { createBillingPortalSession } from "@/server/billing/checkout-service";

/** POST /api/billing/portal — Stripe Customer Portal for plan/payment changes. */
export async function POST() {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const result = await createBillingPortalSession(gate.user.id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ url: result.url });
}
