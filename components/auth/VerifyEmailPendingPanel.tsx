"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthTextField } from "@/components/auth/AuthFields";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { BRAND } from "@/lib/brand";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

type Props = {
  initialEmail?: string;
  /** When true, show that the first delivery may have failed. */
  deliveryHint?: boolean;
};

export function VerifyEmailPendingPanel({
  initialEmail = "",
  deliveryHint = false,
}: Props) {
  const [email, setEmail] = useState(initialEmail);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(
    deliveryHint
      ? "We created your account but could not send the email. Use resend below."
      : null,
  );
  const [error, setError] = useState<string | null>(null);

  async function onResend(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await res.json()) as {
        error?: string;
        message?: string;
        warning?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not resend email.");
        return;
      }
      setMessage(data.warning ?? data.message ?? "Check your inbox.");
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="w-full">
      <div className="mb-6 space-y-1.5 text-left md:text-center">
        <h1 className={AUTH_HEADING}>Verify your email</h1>
        <p className={AUTH_SUBHEADING}>
          We sent a verification link to activate your business on {BRAND.name}.
          The link expires in 24 hours.
        </p>
      </div>

      <form onSubmit={onResend} className="space-y-5">
        <AuthTextField
          id="email"
          label="Email address"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          disabled={pending}
          onChange={setEmail}
        />

        {error ? (
          <p className="text-sm text-red-300" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="text-sm text-[#6ac8c5]" role="status">
            {message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pending}
          className={cn(AUTH_SUBMIT_BUTTON, FOCUS_RING)}
        >
          {pending ? "Sending…" : "Resend verification email"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-[#93A7B8]">
        Already verified?{" "}
        <Link
          href="/login"
          prefetch
          className={cn(
            "font-semibold text-[#6ac8c5] underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
