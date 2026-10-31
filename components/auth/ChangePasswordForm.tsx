"use client";

import { useMemo, useState, type FormEvent } from "react";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import {
  BTN_PRIMARY,
  CREATE_STRIP,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import { changePasswordBodySchema } from "@/lib/validations/auth";

export function ChangePasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    currentPassword?: string;
    newPassword?: string;
    confirm?: string;
  }>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const passwordHint = useMemo(() => {
    if (!newPassword) return "Use at least 8 characters.";
    if (newPassword.length < 8) {
      return `${newPassword.length}/8 characters so far.`;
    }
    return null;
  }, [newPassword]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    const errors: typeof fieldErrors = {};
    const parsed = changePasswordBodySchema.safeParse({
      currentPassword,
      newPassword,
    });
    if (!parsed.success) {
      if (!currentPassword) {
        errors.currentPassword = "Current password is required.";
      }
      errors.newPassword = "Use a password with at least 8 characters.";
    }
    if (!confirm) {
      errors.confirm = "Confirm your new password.";
    } else if (newPassword !== confirm) {
      errors.confirm = "Passwords do not match.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !parsed.success) return;

    setPending(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        redirectTo?: string;
      };
      if (!response.ok) {
        setError(data.error ?? "Could not update password.");
        return;
      }
      if (data.redirectTo) {
        window.location.assign(data.redirectTo);
        return;
      }
      setMessage(data.message ?? "Password updated.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
    } catch {
      setError("Could not update password. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Account"
          description="Change your password. Other signed-in devices will be signed out."
        />
      }
    >
      {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}
      {message ? <FlashMessage tone="success">{message}</FlashMessage> : null}

      <form onSubmit={onSubmit} className={CREATE_STRIP} noValidate>
        <div className="max-w-md space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="currentPassword" className={FIELD_LABEL}>
              Current password
            </label>
            <input
              id="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              value={currentPassword}
              disabled={pending}
              className={FIELD_INPUT}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setFieldErrors((c) => {
                  const next = { ...c };
                  delete next.currentPassword;
                  return next;
                });
              }}
            />
            {fieldErrors.currentPassword ? (
              <p className="text-sm text-destructive" role="alert">
                {fieldErrors.currentPassword}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="newPassword" className={FIELD_LABEL}>
              New password
            </label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              required
              maxLength={128}
              value={newPassword}
              disabled={pending}
              className={FIELD_INPUT}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setFieldErrors((c) => {
                  const next = { ...c };
                  delete next.newPassword;
                  return next;
                });
              }}
            />
            {fieldErrors.newPassword ? (
              <p className="text-sm text-destructive" role="alert">
                {fieldErrors.newPassword}
              </p>
            ) : passwordHint ? (
              <p className="text-xs text-muted-foreground">{passwordHint}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="confirm" className={FIELD_LABEL}>
              Confirm new password
            </label>
            <input
              id="confirm"
              type="password"
              autoComplete="new-password"
              required
              maxLength={128}
              value={confirm}
              disabled={pending}
              className={FIELD_INPUT}
              onChange={(e) => {
                setConfirm(e.target.value);
                setFieldErrors((c) => {
                  const next = { ...c };
                  delete next.confirm;
                  return next;
                });
              }}
            />
            {fieldErrors.confirm ? (
              <p className="text-sm text-destructive" role="alert">
                {fieldErrors.confirm}
              </p>
            ) : null}
          </div>

          <button type="submit" disabled={pending} className={BTN_PRIMARY}>
            {pending ? "Updating…" : "Update password"}
          </button>
        </div>
      </form>
    </PageScaffold>
  );
}
