import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resendVerificationEmail } from "@/server/identity/auth-service";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
  normalizeEmailForRateLimit,
} from "@/server/security/rate-limit";
import { RESEND_EMAIL, RESEND_IP } from "@/server/security/rate-limit/policies";

const bodySchema = z.object({
  email: z.string().email().max(320),
});

export async function POST(request: NextRequest) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }

  const ip = clientIpFromRequest(request);
  const email = normalizeEmailForRateLimit(parsed.data.email);
  const gate = await gateAuthRateLimits(
    request,
    "POST /api/auth/resend-verification",
    [
      { policy: RESEND_IP, subject: ip },
      { policy: RESEND_EMAIL, subject: email },
    ],
  );
  if (!gate.ok) return gate.response;

  const result = await resendVerificationEmail(parsed.data.email);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    message:
      "If an account needs verification, we sent a new email. Check your inbox.",
    email: result.email,
    ...(result.emailDeliveryFailed
      ? {
          emailDeliveryFailed: true,
          warning:
            "We could not send the email right now. Try again in a minute.",
        }
      : {}),
  });
}
