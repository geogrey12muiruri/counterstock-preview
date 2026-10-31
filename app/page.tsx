import { redirect } from "next/navigation";
import { MarketingLanding } from "@/components/marketing/MarketingLanding";
import { getSessionUser } from "@/lib/auth/get-session";
import { resolvePostLoginPath } from "@/lib/auth/post-login-path";

/** Root — show the public story, or route staff into the right destination. */
export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) return <MarketingLanding />;
  redirect(await resolvePostLoginPath(user));
}
