"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BTN_LG, FOCUS_RING } from "@/lib/ui/surface-styles";
import { BTN_GHOST } from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";
import type { BillingPlanId } from "@/lib/billing/plans";

type BillingMe = {
  organizationId: string;
  organizationName: string;
  plan: BillingPlanId;
  effectivePlan: BillingPlanId;
  label: string;
  subscriptionStatus: string | null;
  stripeConfigured: boolean;
  usage: {
    storeCount: number;
    maxStores: number | null;
    seatCount: number;
    maxSeats: number | null;
  };
};

type OrgMember = {
  userId: string;
  name: string;
  email: string;
  role: string;
  status: "active" | "disabled";
};

export function BillingPanel() {
  const searchParams = useSearchParams();
  const [data, setData] = useState<BillingMe | null>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const autoCheckoutDone = useRef(false);

  const reload = useCallback(async () => {
    const [billingRes, membersRes] = await Promise.all([
      fetch("/api/billing/me"),
      fetch("/api/organization/members"),
    ]);
    if (!billingRes.ok) {
      setError("Could not load billing.");
      return;
    }
    setData((await billingRes.json()) as BillingMe);
    if (membersRes.ok) {
      const body = (await membersRes.json()) as { members: OrgMember[] };
      setMembers(body.members);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await reload();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, reload]);

  useEffect(() => {
    if (!data || autoCheckoutDone.current) return;
    const plan = searchParams.get("plan");
    if (plan !== "standard" && plan !== "business") return;
    if (data.effectivePlan !== "free" || !data.stripeConfigured) return;
    autoCheckoutDone.current = true;
    void startCheckout(plan);
  }, [data, searchParams]);

  async function startCheckout(plan: "standard" | "business") {
    setBusy(plan);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !body.url) {
        setError(body.error ?? "Checkout unavailable.");
        return;
      }
      window.location.href = body.url;
    } finally {
      setBusy(null);
    }
  }

  async function openPortal() {
    setBusy("portal");
    setError(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const body = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !body.url) {
        setError(body.error ?? "Portal unavailable.");
        return;
      }
      window.location.href = body.url;
    } finally {
      setBusy(null);
    }
  }

  async function setMemberStatus(
    userId: string,
    status: "active" | "disabled",
  ) {
    setBusy(userId);
    setError(null);
    try {
      const res = await fetch(`/api/organization/members/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Could not update member.");
        return;
      }
      await reload();
    } finally {
      setBusy(null);
    }
  }

  if (!data) {
    return (
      <p className="text-sm text-muted-foreground">
        {error ?? "Loading plan…"}
      </p>
    );
  }

  const storesLabel =
    data.usage.maxStores == null
      ? `${data.usage.storeCount} stores (unlimited)`
      : `${data.usage.storeCount} / ${data.usage.maxStores} stores`;

  const seatsLabel =
    data.usage.maxSeats == null
      ? `${data.usage.seatCount} organization seats (unlimited)`
      : `${data.usage.seatCount} / ${data.usage.maxSeats} organization seats`;

  const effectiveDiffers = data.plan !== data.effectivePlan;

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Billing
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Subscription and entitlements belong to the organization, not the
          signed-in user.
        </p>
      </header>

      <section className="space-y-3 border-t border-border pt-6">
        <p className="text-sm text-muted-foreground">Organization</p>
        <p className="text-xl font-semibold text-foreground">
          {data.organizationName}
        </p>
        <p className="text-sm text-muted-foreground">Current plan</p>
        <p className="text-lg font-semibold text-foreground">{data.label}</p>
        {data.subscriptionStatus ? (
          <p className="text-xs text-muted-foreground">
            Subscription status: {data.subscriptionStatus}
            {effectiveDiffers
              ? ` · effective entitlements: ${data.effectivePlan}`
              : null}
          </p>
        ) : null}
        <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
          <li>{storesLabel}</li>
          <li>{seatsLabel}</li>
          <li className="text-xs">
            Seats = active organization members (OWNER included). Store
            assignments do not add seats.
          </li>
        </ul>
      </section>

      <section className="space-y-3 border-t border-border pt-6">
        <p className="text-sm font-medium text-foreground">Organization seats</p>
        <ul className="space-y-2">
          {members.map((m) => (
            <li
              key={m.userId}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">
                  {m.name}{" "}
                  <span className="font-normal text-muted-foreground">
                    ({m.role})
                  </span>
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {m.email}
                  {m.status === "disabled" ? " · disabled" : ""}
                </p>
              </div>
              {m.status === "active" ? (
                <button
                  type="button"
                  disabled={busy != null}
                  onClick={() => void setMemberStatus(m.userId, "disabled")}
                  className={cn(BTN_GHOST, FOCUS_RING, "shrink-0 text-xs")}
                >
                  Disable
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy != null}
                  onClick={() => void setMemberStatus(m.userId, "active")}
                  className={cn(BTN_GHOST, FOCUS_RING, "shrink-0 text-xs")}
                >
                  Enable
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {!data.stripeConfigured ? (
        <p className="text-sm text-amber-200/90">
          Stripe keys are not set in this environment. Entitlements still apply
          from the organization subscription.
        </p>
      ) : null}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-3 sm:flex-row">
        {data.effectivePlan === "free" ? (
          <>
            <button
              type="button"
              disabled={busy != null}
              onClick={() => void startCheckout("standard")}
              className={cn(BTN_LG, FOCUS_RING, "rounded-md")}
            >
              {busy === "standard" ? "Redirecting…" : "Upgrade to Standard"}
            </button>
            <button
              type="button"
              disabled={busy != null}
              onClick={() => void startCheckout("business")}
              className={cn(
                BTN_LG,
                FOCUS_RING,
                "rounded-md border border-border bg-transparent",
              )}
            >
              {busy === "business" ? "Redirecting…" : "Upgrade to Business"}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy != null}
            onClick={() => void openPortal()}
            className={cn(BTN_LG, FOCUS_RING, "rounded-md")}
          >
            {busy === "portal" ? "Opening…" : "Manage subscription"}
          </button>
        )}
      </section>
    </div>
  );
}
