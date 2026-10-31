import { redirect } from "next/navigation";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
} from "@/components/auth/auth-glass-styles";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { getSessionUser } from "@/lib/auth/get-session";
import { isSelfServeEnabled } from "@/lib/onboarding/self-serve";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { FOCUS_RING } from "@/lib/ui/surface-styles";

export default async function RegisterPage() {
  const user = await getSessionUser();
  if (user) redirect("/");

  if (!isSelfServeEnabled()) {
    return (
      <div className="space-y-4">
        <div className="space-y-1.5 text-left md:text-center">
          <h1 className={AUTH_HEADING}>Signup unavailable</h1>
          <p className={AUTH_SUBHEADING}>
            Public self-serve signup is currently closed. If you already have an
            account, sign in to continue.
          </p>
        </div>
        <Link
          href="/login"
          prefetch
          className={cn(
            "inline-flex font-medium text-white underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Sign in
        </Link>
      </div>
    );
  }

  return <RegisterForm />;
}
