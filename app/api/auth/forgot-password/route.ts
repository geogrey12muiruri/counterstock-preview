import { NextRequest, NextResponse } from "next/server";
import { forgotPasswordBodySchema } from "@/lib/validations/auth";
import { requestPasswordReset } from "@/server/identity/auth-service";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
  normalizeEmailForRateLimit,
} from "@/server/security/rate-limit";
import { FORGOT_EMAIL, FORGOT_IP } from "@/server/security/rate-limit/policies";

export async function POST(request: NextRequest) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = forgotPasswordBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  // Limits apply to the submitted email before any account lookup (enumeration-safe).
  const ip = clientIpFromRequest(request);
  const email = normalizeEmailForRateLimit(parsed.data.email);
  const gate = await gateAuthRateLimits(
    request,
    "POST /api/auth/forgot-password",
    [
      { policy: FORGOT_IP, subject: ip },
      { policy: FORGOT_EMAIL, subject: email },
    ],
  );
  if (!gate.ok) return gate.response;

  const result = await requestPasswordReset(parsed.data);
  return NextResponse.json({ message: result.message });
}
