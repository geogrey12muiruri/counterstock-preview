"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthPasswordField, AuthTextField } from "@/components/auth/AuthFields";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { safeInternalPath } from "@/lib/auth/safe-next-path";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { loginBodySchema } from "@/lib/validations/auth";
import { cn } from "@/lib/utils";

type FieldErrors = {
  email?: string;
  password?: string;
};

function oauthUserMessage(code: string | null): string | null {
  switch (code) {
    case "failed":
      return "Google sign-in failed. Try again or use email and password.";
    case "service_unavailable":
      return "We can't reach our servers right now, so sign-in isn't available. Please try again in a moment.";
    case "unavailable":
      // Shared for email collision, self-serve-off, and other blocked paths —
      // must not imply whether a BKG account exists.
      return "Google sign-in is not available right now. Try email and password, or connect Google from Account settings after signing in.";
    case "unverified_email":
      return "Google did not provide a verified email. Use email and password, or verify the address with Google first.";
    case "disabled":
      return "This account cannot sign in.";
    case "not_configured":
      return "Google sign-in is not configured on this environment.";
    case "link_required_session":
      return "Sign in first, then connect Google from Account settings.";
    case "link_conflict":
      return "That Google account is already connected to a different user.";
    default:
      return null;
  }
}

function mapLoginErrors(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  const parsed = loginBodySchema.safeParse({ email, password });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "email" && !errors.email) {
        errors.email = !email.trim()
          ? "Email is required."
          : issue.code === "invalid_string"
            ? "Enter a valid email address."
            : issue.message;
      }
      if (key === "password" && !errors.password) {
        errors.password = "Password is required.";
      }
    }
  }

  return errors;
}

export function LoginForm({
  googleOAuthEnabled = false,
}: {
  googleOAuthEnabled?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeInternalPath(searchParams.get("next"));
  const resetSuccess = searchParams.get("reset") === "1";
  const oauthCode = searchParams.get("oauth");
  const oauthMessage = oauthUserMessage(oauthCode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<Record<keyof FieldErrors, boolean>>({
    email: false,
    password: false,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setFormError(null);
  }

  function markTouched(field: keyof FieldErrors) {
    setTouched((current) => ({ ...current, [field]: true }));
    const next = mapLoginErrors(email, password);
    setFieldErrors((current) => ({
      ...current,
      [field]: next[field],
    }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextErrors = mapLoginErrors(email, password);
    setFieldErrors(nextErrors);
    setTouched({ email: true, password: true });
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        redirectTo?: string;
        email?: string;
      };
      if (!res.ok) {
        if (
          res.status === 403 &&
          data.code === "EMAIL_VERIFICATION_REQUIRED" &&
          data.redirectTo
        ) {
          router.replace(data.redirectTo);
          return;
        }
        setFormError(data.error ?? "Login failed.");
        return;
      }
      router.replace(nextPath ?? data.redirectTo ?? "/");
      router.refresh();
    } catch {
      setFormError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  const googleHref = nextPath
    ? `/api/auth/oauth/google?mode=login&next=${encodeURIComponent(nextPath)}`
    : "/api/auth/oauth/google?mode=login";

  return (
    <form onSubmit={onSubmit} className="w-full" noValidate>
      <div className="flex flex-col gap-3">
        <div className="mb-2 space-y-1.5 text-left md:mb-4 md:text-center">
          <h1 className={AUTH_HEADING}>Welcome back</h1>
          <p className={AUTH_SUBHEADING}>Enter your credentials to continue.</p>
          {resetSuccess ? (
            <p
              className="mt-2 border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-[#F2F4F5]"
              role="status"
            >
              Password updated. Sign in with your new password.
            </p>
          ) : null}
          {oauthMessage ? (
            <p
              className="mt-2 border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-[#F2F4F5]"
              role="status"
            >
              {oauthMessage}
            </p>
          ) : null}
        </div>

        <AuthTextField
          id="email"
          label="Email address"
          labelHidden
          name="email"
          type="email"
          inputMode="email"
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
          error={touched.email ? (fieldErrors.email ?? null) : null}
          onChange={(value) => {
            setEmail(value);
            clearFieldError("email");
          }}
          onBlur={() => markTouched("email")}
        />

        <AuthPasswordField
          id="password"
          label="Password"
          labelHidden
          name="password"
          autoComplete="current-password"
          required
          maxLength={128}
          value={password}
          disabled={pending}
          placeholder="Password"
          error={touched.password ? (fieldErrors.password ?? null) : null}
          onChange={(value) => {
            setPassword(value);
            clearFieldError("password");
          }}
          onBlur={() => markTouched("password")}
        />

        <p className="-mt-0.5 text-right text-[0.8125rem]">
          <Link
            href="/forgot-password"
            prefetch
            className={cn(
              "font-medium text-[#888] underline-offset-2 hover:text-white hover:underline",
              FOCUS_RING,
            )}
          >
            Forgot password?
          </Link>
        </p>

        {formError ? (
          <p className="text-left text-sm text-[#fb7185]" role="alert">
            {formError}
          </p>
        ) : null}

        {googleOAuthEnabled ? (
          <>
            <div className="my-1 h-px w-full bg-[#222] md:my-3" />
            <a
              href={googleHref}
              className={cn(
                FOCUS_RING,
                "inline-flex h-12 w-full items-center justify-center gap-2 rounded-none border border-[#333] bg-transparent text-sm font-medium text-white transition-colors hover:bg-white/5 md:h-10",
              )}
            >
              <GoogleIcon />
              Continue with Google
            </a>
          </>
        ) : null}

        <div className="mt-1 text-center">
          <button
            type="submit"
            disabled={pending}
            className={AUTH_SUBMIT_BUTTON}
          >
            {pending ? "Signing in…" : "Sign in"}
          </button>
          <p className="mt-4 text-[0.8125rem] text-[#888]">
            Don&apos;t have an account?{" "}
            <Link
              href="/register"
              prefetch
              className={cn(
                "font-medium text-white underline-offset-2 hover:underline",
                FOCUS_RING,
              )}
            >
              Sign Up
            </Link>
          </p>
          <p className="mt-2.5 text-[0.6875rem] leading-4 text-[#555]">
            By continuing you agree to our Terms and Privacy Policy.
          </p>
        </div>
      </div>
    </form>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
