"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { AuthPasswordField, AuthTextField } from "@/components/auth/AuthFields";
import {
  AUTH_HEADING,
  AUTH_SUBHEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { registerBodySchema } from "@/lib/validations/auth";
import { cn } from "@/lib/utils";

type FieldErrors = {
  name?: string;
  organizationName?: string;
  email?: string;
  password?: string;
  confirm?: string;
};

type Step = 1 | 2;

const STEP_COPY = {
  1: {
    title: "Create your account",
    subtitle: "Your details and business.",
  },
  2: {
    title: "Create a password",
    subtitle: "Secure your account to continue.",
  },
} as const;

function mapRegisterErrors(
  name: string,
  organizationName: string,
  email: string,
  password: string,
  confirm: string,
): FieldErrors {
  const errors: FieldErrors = {};
  const parsed = registerBodySchema.safeParse({
    name,
    organizationName,
    email,
    password,
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "name" && !errors.name) {
        errors.name =
          issue.code === "too_small" ? "Name is required." : issue.message;
      }
      if (key === "organizationName" && !errors.organizationName) {
        errors.organizationName =
          issue.code === "too_small"
            ? "Business name is required."
            : issue.message;
      }
      if (key === "email" && !errors.email) {
        errors.email = !email.trim()
          ? "Email is required."
          : issue.code === "invalid_string"
            ? "Enter a valid email address."
            : issue.message;
      }
      if (key === "password" && !errors.password) {
        errors.password =
          issue.code === "too_small"
            ? "Password must be at least 8 characters."
            : issue.message;
      }
    }
  }

  if (confirm.length === 0) {
    errors.confirm = "Confirm your password.";
  } else if (password !== confirm) {
    errors.confirm = "Passwords do not match.";
  }

  return errors;
}

function StepIndicator({ step }: { step: Step }) {
  return (
    <div
      className="mb-4 flex items-center justify-start gap-2 md:justify-center"
      aria-label={`Step ${step} of 2`}
    >
      {([1, 2] as const).map((n) => (
        <span
          key={n}
          className={cn(
            "h-px w-8 transition-colors",
            n <= step ? "bg-white" : "bg-[#333]",
          )}
          aria-hidden
        />
      ))}
    </div>
  );
}

function ActionButtons({
  step,
  pending,
  onBack,
}: {
  step: Step;
  pending: boolean;
  onBack: () => void;
}) {
  return (
    <div className={cn("flex gap-2", step === 2 && "flex-row")}>
      {step === 2 ? (
        <button
          type="button"
          disabled={pending}
          onClick={onBack}
          className={cn(
            FOCUS_RING,
            "inline-flex h-12 flex-1 items-center justify-center border border-[#333] bg-transparent text-sm font-medium text-white transition-colors hover:bg-white/5 disabled:opacity-60 md:h-10",
          )}
        >
          Back
        </button>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={cn(AUTH_SUBMIT_BUTTON, step === 2 && "flex-1")}
      >
        {step === 1 ? "Continue" : pending ? "Creating…" : "Create account"}
      </button>
    </div>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<Record<keyof FieldErrors, boolean>>({
    name: false,
    organizationName: false,
    email: false,
    password: false,
    confirm: false,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const passwordReady = password.length >= 8;
  const passwordsMatch = confirm.length > 0 && password === confirm;

  const passwordHint = useMemo(() => {
    if (!password) return undefined;
    if (!passwordReady) return `${password.length}/8 characters`;
    return undefined;
  }, [password, passwordReady]);

  const confirmHint = useMemo(() => {
    if (!confirm) return undefined;
    if (passwordsMatch) return "Passwords match.";
    return undefined;
  }, [confirm, passwordsMatch]);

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
    const next = mapRegisterErrors(
      name,
      organizationName,
      email,
      password,
      confirm,
    );
    setFieldErrors((current) => ({
      ...current,
      [field]: next[field],
    }));
  }

  function goToStep2() {
    setFormError(null);
    const all = mapRegisterErrors(
      name,
      organizationName,
      email,
      password,
      confirm,
    );
    const step1Errors: FieldErrors = {};
    if (all.name) step1Errors.name = all.name;
    if (all.organizationName)
      step1Errors.organizationName = all.organizationName;
    if (all.email) step1Errors.email = all.email;

    setFieldErrors(step1Errors);
    setTouched((current) => ({
      ...current,
      name: true,
      organizationName: true,
      email: true,
    }));

    if (Object.keys(step1Errors).length > 0) return;
    setStep(2);
  }

  function onBack() {
    setFormError(null);
    setStep(1);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (step === 1) {
      goToStep2();
      return;
    }

    const nextErrors = mapRegisterErrors(
      name,
      organizationName,
      email,
      password,
      confirm,
    );
    setFieldErrors(nextErrors);
    setTouched({
      name: true,
      organizationName: true,
      email: true,
      password: true,
      confirm: true,
    });

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.name || nextErrors.organizationName || nextErrors.email) {
        setStep(1);
      }
      return;
    }

    setPending(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          organizationName: organizationName.trim(),
          email: email.trim(),
          password,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        redirectTo?: string;
        verificationRequired?: boolean;
      };
      if (!res.ok) {
        setFormError(data.error ?? "Registration failed.");
        return;
      }
      router.replace(data.redirectTo ?? "/verify-email/pending");
      router.refresh();
    } catch {
      setFormError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  const copy = STEP_COPY[step];

  return (
    <form onSubmit={onSubmit} className="w-full" noValidate>
      <div className="flex flex-col gap-3">
        <StepIndicator step={step} />

        <div className="mb-2 space-y-1.5 text-left md:mb-4 md:text-center">
          <h1 className={AUTH_HEADING}>{copy.title}</h1>
          <p className={AUTH_SUBHEADING}>
            {copy.subtitle}
          </p>
        </div>

        {step === 1 ? (
          <>
            <AuthTextField
              id="name"
              label="Your name"
              labelHidden
              name="name"
              autoComplete="name"
              autoFocus
              required
              maxLength={120}
              value={name}
              disabled={pending}
              placeholder="Full name"
              error={touched.name ? (fieldErrors.name ?? null) : null}
              onChange={(value) => {
                setName(value);
                clearFieldError("name");
              }}
              onBlur={() => markTouched("name")}
            />

            <AuthTextField
              id="organizationName"
              label="Business name"
              labelHidden
              name="organizationName"
              autoComplete="organization"
              required
              maxLength={120}
              value={organizationName}
              disabled={pending}
              placeholder="Business name"
              error={
                touched.organizationName
                  ? (fieldErrors.organizationName ?? null)
                  : null
              }
              onChange={(value) => {
                setOrganizationName(value);
                clearFieldError("organizationName");
              }}
              onBlur={() => markTouched("organizationName")}
            />

            <AuthTextField
              id="email"
              label="Email"
              labelHidden
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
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
          </>
        ) : (
          <>
            <AuthPasswordField
              id="password"
              label="Password"
              labelHidden
              name="password"
              autoComplete="new-password"
              autoFocus
              required
              minLength={8}
              maxLength={128}
              value={password}
              disabled={pending}
              placeholder="Password (min 8 characters)"
              hint={passwordHint}
              error={touched.password ? (fieldErrors.password ?? null) : null}
              onChange={(value) => {
                setPassword(value);
                clearFieldError("password");
                if (touched.confirm) clearFieldError("confirm");
              }}
              onBlur={() => markTouched("password")}
            />

            <AuthPasswordField
              id="confirm"
              label="Confirm password"
              labelHidden
              name="confirm-password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={confirm}
              disabled={pending}
              placeholder="Confirm password"
              hint={confirmHint}
              error={touched.confirm ? (fieldErrors.confirm ?? null) : null}
              onChange={(value) => {
                setConfirm(value);
                clearFieldError("confirm");
              }}
              onBlur={() => markTouched("confirm")}
            />
          </>
        )}

        {formError ? (
          <p className="text-left text-sm text-[#fb7185]" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="mt-1 text-center">
          <ActionButtons step={step} pending={pending} onBack={onBack} />
          <p className="mt-4 text-[0.8125rem] text-[#888]">
            Already have an account?{" "}
            <Link
              href="/login"
              prefetch
              className={cn(
                "font-medium text-white underline-offset-2 hover:underline",
                FOCUS_RING,
              )}
            >
              Sign In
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
