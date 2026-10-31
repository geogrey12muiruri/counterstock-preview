import { NextRequest, NextResponse } from "next/server";
import { registerBodySchema } from "@/lib/validations/auth";
import { registerUser } from "@/server/identity/auth-service";
import { isSelfServeEnabled } from "@/lib/onboarding/self-serve";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
  normalizeEmailForRateLimit,
} from "@/server/security/rate-limit";
import {
  REGISTER_EMAIL,
  REGISTER_IP,
} from "@/server/security/rate-limit/policies";

export async function POST(request: NextRequest) {
  if (!isSelfServeEnabled()) {
    return NextResponse.json(
      { error: "Public signup is not available." },
      { status: 403 },
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = registerBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Check name, organization name, email, and password (min 8 characters).",
      },
      { status: 400 },
    );
  }

  const ip = clientIpFromRequest(request);
  const email = normalizeEmailForRateLimit(parsed.data.email);
  const gate = await gateAuthRateLimits(request, "POST /api/auth/register", [
    { policy: REGISTER_IP, subject: ip },
    { policy: REGISTER_EMAIL, subject: email },
  ]);
  if (!gate.ok) return gate.response;

  const result = await registerUser(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // No session cookie until email verification succeeds.
  const pendingPath = `/verify-email/pending?email=${encodeURIComponent(result.email)}${
    result.emailDeliveryFailed ? "&delivery=failed" : ""
  }`;
  return NextResponse.json(
    {
      message: "Check your email to verify your account.",
      verificationRequired: true,
      email: result.email,
      redirectTo: pendingPath,
      ...(result.emailDeliveryFailed
        ? {
            emailDeliveryFailed: true,
            warning:
              "Account created, but we could not send the verification email. Use resend on the next screen.",
          }
        : {}),
    },
    { status: 201 },
  );
}
