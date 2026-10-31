import { NextRequest, NextResponse } from "next/server";
import { resetPasswordBodySchema } from "@/lib/validations/auth";
import { resetPasswordWithToken } from "@/server/identity/auth-service";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
} from "@/server/security/rate-limit";
import { RESET_IP } from "@/server/security/rate-limit/policies";

/**
 * Consume a PASSWORD_RESET token and set a new password.
 * Does not issue a session — user must sign in (Option A).
 */
export async function POST(request: NextRequest) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = resetPasswordBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Check your reset link and use a password with at least 8 characters.",
      },
      { status: 400 },
    );
  }

  const ip = clientIpFromRequest(request);
  const gate = await gateAuthRateLimits(
    request,
    "POST /api/auth/reset-password",
    [{ policy: RESET_IP, subject: ip }],
  );
  if (!gate.ok) return gate.response;

  const result = await resetPasswordWithToken(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    ok: true,
    message: "Password updated. Please sign in with your new password.",
    redirectTo: "/login?reset=1",
  });
}
