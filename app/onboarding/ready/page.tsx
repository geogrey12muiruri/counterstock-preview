import Link from "next/link";
import {
  AUTH_HEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import {
  ONBOARDING_WORKSPACE_LANDING,
  requireOnboardingReady,
} from "@/server/onboarding/onboarding-routes";

/**
 * Onboarding — Ready. Outside `(flow)` on purpose: it renders once the
 * organization is `complete` and stock has been recorded or explicitly skipped.
 *
 * Milestone A (workspace access) is always true here. Milestone B (inventory
 * ready) comes from shared `assessInventoryReadiness` via `hasOpeningStock` —
 * skip cookie is never Milestone B.
 */
export default async function OnboardingReadyPage() {
  const { stock } = await requireOnboardingReady();

  const stockDone = Boolean(stock?.hasOpeningStock);
  const stockSkipped = Boolean(stock?.stockSkipped) && !stockDone;

  const heading = stockDone ? "Inventory is ready" : "Workspace is ready";
  const blurb = stockDone
    ? "Location, product, and opening stock are set. Open inventory to review on-hand quantities."
    : "Your location and first product are set. Opening stock was skipped — finish it from Inventory when you are ready. The setup guide will keep reminding you.";

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success/15 text-success">
          <svg
            className="size-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <h1 className={AUTH_HEADING}>{heading}</h1>
        <p className="text-[0.875rem] leading-6 text-[#93A7B8]">{blurb}</p>
      </div>

      <ul className="space-y-2 rounded-md border border-[#2a2a2a] px-4 py-3 text-left text-[0.8125rem] text-[#F2F4F5]">
        <li className="flex justify-between gap-3">
          <span>Location</span>
          <span className="text-success">Done</span>
        </li>
        <li className="flex justify-between gap-3">
          <span>Product</span>
          <span className="text-success">Done</span>
        </li>
        <li className="flex justify-between gap-3">
          <span>Opening stock</span>
          <span className={stockDone ? "text-success" : "text-[#93A7B8]"}>
            {stockDone ? "Done" : stockSkipped ? "Skipped" : "Not yet"}
          </span>
        </li>
      </ul>

      <Link href={ONBOARDING_WORKSPACE_LANDING} className={AUTH_SUBMIT_BUTTON}>
        Open inventory
      </Link>
      <p className="text-center text-xs text-[#6B7F8F]">
        Later:{" "}
        <Link
          href="/workspace/products"
          className="text-white underline-offset-2 hover:underline"
        >
          set a sell price
        </Link>
        {" · "}
        <Link
          href="/workspace/team"
          className="text-white underline-offset-2 hover:underline"
        >
          invite a teammate
        </Link>
      </p>
    </div>
  );
}
