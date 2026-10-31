import Link from "next/link";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
} from "@/components/auth/auth-glass-styles";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

type Props = {
  searchParams: Promise<{ error?: string; token?: string }>;
};

/**
 * Verification landing for failures / manual guidance.
 * Successful links hit GET /api/auth/verify-email?token=… which sets the session.
 */
export default async function VerifyEmailPage({ searchParams }: Props) {
  const params = await searchParams;
  const error =
    typeof params.error === "string" && params.error.length > 0
      ? params.error
      : null;
  const hasToken = typeof params.token === "string" && params.token.length > 0;

  if (hasToken && !error) {
    const { redirect } = await import("next/navigation");
    redirect(
      `/api/auth/verify-email?token=${encodeURIComponent(params.token!)}`,
    );
  }

  return (
    <>
      <div className="space-y-1.5 text-left md:text-center">
        <h1 className={AUTH_HEADING}>
          {error ? "Verification failed" : "Verify your email"}
        </h1>
        <p className={AUTH_SUBHEADING}>
          {error ??
            "Open the link from your verification email to activate your account."}
        </p>
      </div>
      <div className="mt-6 flex flex-col gap-2.5 text-center text-sm">
        <Link
          href="/verify-email/pending"
          prefetch
          className={cn(
            "font-medium text-white underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Resend verification email
        </Link>
        <Link
          href="/login"
          prefetch
          className={cn(
            "text-[#888] underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Back to sign in
        </Link>
      </div>
    </>
  );
}
