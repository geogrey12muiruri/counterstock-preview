import { CREATE_STRIP, BTN_PRIMARY } from "@/lib/ui/app-shell-styles";
import { PageHeader } from "@/components/layout/PageHeader";
import { FlashMessage } from "@/components/shared/FlashMessage";

export function ConnectGooglePanel({
  linked,
  flash,
}: {
  linked: boolean;
  flash: string | null;
}) {
  const linkedFlash = flash === "linked";
  const conflictFlash = flash === "link_conflict";
  const failedFlash =
    flash === "failed" ||
    flash === "link_required_session" ||
    flash === "not_configured";

  return (
    <section className={CREATE_STRIP}>
      <PageHeader
        title="Sign-in methods"
        description="Connect Google for passwordless sign-in. Organization roles and store access stay the same."
      />
      {linkedFlash ? (
        <FlashMessage tone="success">Google account connected.</FlashMessage>
      ) : null}
      {conflictFlash ? (
        <FlashMessage tone="danger">
          That Google account is already connected to a different user.
        </FlashMessage>
      ) : null}
      {failedFlash ? (
        <FlashMessage tone="danger">
          Could not connect Google. Try again.
        </FlashMessage>
      ) : null}
      {linked ? (
        <p className="text-sm text-muted-foreground">
          Google is connected to this account.
        </p>
      ) : (
        <a
          href="/api/auth/oauth/google?mode=link&next=/workspace/account"
          className={BTN_PRIMARY}
        >
          Connect Google
        </a>
      )}
    </section>
  );
}
