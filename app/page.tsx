import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/get-session";
import { resolvePostLoginPath } from "@/lib/auth/post-login-path";

/**
 * Root entry — unauthenticated visitors go to login (no marketing landing).
 * Signed-in users continue to their post-login destination.
 */
export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  redirect(await resolvePostLoginPath(user));
}
