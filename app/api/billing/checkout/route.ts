import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  createCheckoutSession,
  parseCheckoutPlan,
} from "@/server/billing/checkout-service";

/** POST /api/billing/checkout — start Stripe Checkout for Standard/Business. */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const plan = parseCheckoutPlan(
    typeof json === "object" && json && "plan" in json
      ? (json as { plan: unknown }).plan
      : null,
  );
  if (!plan) {
    return NextResponse.json(
      { error: "Choose plan: standard or business." },
      { status: 400 },
    );
  }

  const result = await createCheckoutSession(gate.user.id, plan);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ url: result.url });
}
