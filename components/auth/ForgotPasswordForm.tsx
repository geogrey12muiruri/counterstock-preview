"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthTextField } from "@/components/auth/AuthFields";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { forgotPasswordBodySchema } from "@/lib/validations/auth";
import { cn } from "@/lib/utils";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setMessage(null);

    const parsed = forgotPasswordBodySchema.safeParse({ email });
    if (!parsed.success) {
      setFieldError("Enter a valid email address.");
      return;
    }
    setFieldError(null);
    setPending(true);

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!response.ok) {
        setFormError(data.error ?? "Could not send reset email.");
        return;
      }
      setMessage(
        data.message ??
          "If an account exists for that email, we sent a password reset link.",
      );
    } catch {
      setFormError("Could not send reset email. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="w-full">
      <div className="mb-5 space-y-1.5 text-left md:mb-6 md:text-center">
        <h1 className={AUTH_HEADING}>Forgot password</h1>
        <p className={AUTH_SUBHEADING}>
          We&apos;ll email a reset link if an account exists.
        </p>
      </div>

      {message ? (
        <p
          className="rounded-md border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm text-[#F2F4F5]"
          role="status"
        >
          {message}
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
          <AuthTextField
            id="email"
            label="Email"
            labelHidden
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            required
            maxLength={255}
            value={email}
            disabled={pending}
            placeholder="name@work-email.com"
            error={fieldError}
            onChange={(value) => {
              setEmail(value);
              setFieldError(null);
              setFormError(null);
            }}
          />

          {formError ? (
            <p className="text-left text-sm text-[#fb7185]" role="alert">
              {formError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={pending}
            className={AUTH_SUBMIT_BUTTON}
          >
            {pending ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}

      <p className="mt-4 text-center text-[0.8125rem] text-[#888]">
        Remembered it?{" "}
        <Link
          href="/login"
          prefetch
          className={cn(
            "font-medium text-white underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
