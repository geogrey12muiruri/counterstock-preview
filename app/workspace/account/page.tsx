import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { ConnectGooglePanel } from "@/components/auth/ConnectGooglePanel";
import { isGoogleOAuthConfigured } from "@/server/identity/oauth/config";
import { userHasGoogleIdentity } from "@/server/identity/oauth/identities";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

export default async function WorkspaceAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ oauth?: string }>;
}) {
  const ctx = await requireWorkspaceContext();
  const params = await searchParams;
  const googleConfigured = isGoogleOAuthConfigured();
  const googleLinked = googleConfigured
    ? await userHasGoogleIdentity(ctx.user.id)
    : false;

  return (
    <div className="space-y-8">
      {googleConfigured ? (
        <ConnectGooglePanel
          linked={googleLinked}
          flash={params.oauth ?? null}
        />
      ) : null}
      <ChangePasswordForm />
    </div>
  );
}
