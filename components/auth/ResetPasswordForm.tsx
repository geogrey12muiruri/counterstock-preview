"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { AuthPasswordField } from "@/components/auth/AuthFields";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { resetPasswordBodySchema } from "@/lib/validations/auth";
import { cn } from "@/lib/utils";

type Props = {
  token: string;
};

export function ResetPasswordForm({ token }: Props) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    password?: string;
    confirm?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const tokenMissing = !token || token.length < 16;

  const passwordHint = useMemo(() => {
    if (!password) return "Use at least 8 characters.";
    if (password.length < 8) return `${password.length}/8 characters so far.`;
    return "Looks good.";
  }, [password]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (tokenMissing) {
      setFormError("This reset link is missing or invalid.");
      return;
    }

    const errors: { password?: string; confirm?: string } = {};
    const parsed = resetPasswordBodySchema.safeParse({ token, password });
    if (!parsed.success) {
      errors.password = "Use a password with at least 8 characters.";
    }
    if (!confirm) {
      errors.confirm = "Confirm your password.";
    } else if (password !== confirm) {
      errors.confirm = "Passwords do not match.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !parsed.success) return;

    setPending(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        redirectTo?: string;
      };
      if (!response.ok) {
        setFormError(data.error ?? "Could not reset password.");
        return;
      }
      router.replace(data.redirectTo ?? "/login?reset=1");
    } catch {
      setFormError("Could not reset password. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (tokenMissing) {
    return (
      <div className="w-full">
        <div className="space-y-1.5 text-left md:text-center">
          <h1 className={AUTH_HEADING}>Reset password</h1>
          <p className={AUTH_SUBHEADING}>
            This reset link is missing or invalid. Request a new one from the
            forgot-password page.
          </p>
        </div>
        <p className="mt-6 text-center text-sm text-[#888]">
          <Link
            href="/forgot-password"
            prefetch
            className={cn(
              "font-medium text-white underline-offset-2 hover:underline",
              FOCUS_RING,
            )}
          >
            Request a new link
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="space-y-1.5 text-left md:text-center">
        <h1 className={AUTH_HEADING}>Choose a new password</h1>
        <p className={AUTH_SUBHEADING}>
          After saving, you will sign in with your new password.
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
        <AuthPasswordField
          id="password"
          label="New password"
          name="password"
          autoComplete="new-password"
          required
          maxLength={128}
          value={password}
          disabled={pending}
          placeholder="Create a password"
          hint={passwordHint}
          error={fieldErrors.password ?? null}
          onChange={(value) => {
            setPassword(value);
            setFieldErrors((c) => {
              const next = { ...c };
              delete next.password;
              return next;
            });
            setFormError(null);
          }}
        />

        <AuthPasswordField
          id="confirm"
          label="Confirm password"
          name="confirm-password"
          autoComplete="new-password"
          required
          maxLength={128}
          value={confirm}
          disabled={pending}
          placeholder="Repeat password"
          error={fieldErrors.confirm ?? null}
          onChange={(value) => {
            setConfirm(value);
            setFieldErrors((c) => {
              const next = { ...c };
              delete next.confirm;
              return next;
            });
            setFormError(null);
          }}
        />

        {formError ? (
          <p className="text-sm text-[#fb7185]" role="alert">
            {formError}
          </p>
        ) : null}

        <button type="submit" disabled={pending} className={AUTH_SUBMIT_BUTTON}>
          {pending ? "Updating…" : "Update password"}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-[#888]">
        <Link
          href="/login"
          prefetch
          className={cn(
            "font-medium text-white underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
