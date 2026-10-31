import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";
import { getSessionUser } from "@/lib/auth/get-session";
import { isGoogleOAuthConfigured } from "@/server/identity/oauth/config";

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect("/");

  const googleOAuthEnabled = isGoogleOAuthConfigured();

  return (
    <Suspense fallback={null}>
      <LoginForm googleOAuthEnabled={googleOAuthEnabled} />
    </Suspense>
  );
}
