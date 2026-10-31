"use client";

import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { AUTH_FORM_FIELD } from "@/components/auth/auth-glass-styles";
import { cn } from "@/lib/utils";

export const AUTH_LABEL = "text-xs font-medium text-[#F2F4F5]";
export const AUTH_HINT = "text-[0.6875rem] leading-4 text-[#6B7F8F]";
export const AUTH_FIELD_ERROR = "text-[0.6875rem] leading-4 text-[#fb7185]";

type AuthFieldShellProps = {
  id: string;
  label: ReactNode;
  hint?: string | undefined;
  error?: string | null | undefined;
  /** Hide the visible label (still exposed to assistive tech). */
  labelHidden?: boolean;
  children: ReactNode;
};

function AuthFieldShell({
  id,
  label,
  hint,
  error,
  labelHidden = false,
  children,
}: AuthFieldShellProps) {
  return (
    <div className={cn("text-left", labelHidden ? "space-y-0.5" : "space-y-1")}>
      <label
        htmlFor={id}
        className={cn(AUTH_LABEL, labelHidden && "sr-only")}
      >
        {label}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className={AUTH_HINT}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className={AUTH_FIELD_ERROR} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type AuthTextFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "className" | "onChange"
> & {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  hint?: string | undefined;
  error?: string | null | undefined;
  labelHidden?: boolean;
  className?: string;
};

export function AuthTextField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  labelHidden = false,
  className,
  disabled,
  ...inputProps
}: AuthTextFieldProps) {
  const describedBy =
    [hint && !error ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <AuthFieldShell
      id={id}
      label={label}
      hint={hint}
      error={error}
      labelHidden={labelHidden}
    >
      <input
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          AUTH_FORM_FIELD,
          error &&
            "border-[#fb7185] focus:border-[#fb7185] focus-visible:border-[#fb7185]",
          className,
        )}
        {...inputProps}
      />
    </AuthFieldShell>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg
        className="size-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M3 3l18 18" />
        <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
        <path d="M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9.3 3.1 11 7-.5 1.2-1.2 2.3-2.1 3.2" />
        <path d="M6.1 6.1C4.2 7.4 2.7 9.2 1.9 12c1.7 3.9 6 7 10.1 7 1.4 0 2.7-.3 3.9-.8" />
      </svg>
    );
  }

  return (
    <svg
      className="size-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

type AuthPasswordFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "type" | "className" | "onChange"
> & {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  hint?: string | undefined;
  error?: string | null | undefined;
  labelHidden?: boolean;
  className?: string;
};

export function AuthPasswordField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  labelHidden = false,
  className,
  disabled,
  ...inputProps
}: AuthPasswordFieldProps) {
  const reactId = useId();
  const [visible, setVisible] = useState(false);

  const describedBy =
    [hint && !error ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <AuthFieldShell
      id={id}
      label={label}
      hint={hint}
      error={error}
      labelHidden={labelHidden}
    >
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            AUTH_FORM_FIELD,
            "pr-10",
            error &&
              "border-[#fb7185] focus:border-[#fb7185] focus-visible:border-[#fb7185]",
            className,
          )}
          {...inputProps}
        />
        <button
          id={`${id}-visibility-${reactId}`}
          type="button"
          disabled={disabled}
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className={cn(
            "absolute top-1/2 right-0 flex size-9 -translate-y-1/2 items-center justify-center text-[#8a8a8a] transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white disabled:opacity-50",
          )}
        >
          <EyeIcon open={visible} />
        </button>
      </div>
    </AuthFieldShell>
  );
}
