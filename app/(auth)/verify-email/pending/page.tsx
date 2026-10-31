import { Suspense } from "react";
import { VerifyEmailPendingPanel } from "@/components/auth/VerifyEmailPendingPanel";

type Props = {
  searchParams: Promise<{ email?: string; delivery?: string }>;
};

export default async function VerifyEmailPendingPage({ searchParams }: Props) {
  const params = await searchParams;
  const email = typeof params.email === "string" ? params.email : "";
  const deliveryHint = params.delivery === "failed";

  return (
    <Suspense fallback={null}>
      <VerifyEmailPendingPanel
        initialEmail={email}
        deliveryHint={deliveryHint}
      />
    </Suspense>
  );
}
