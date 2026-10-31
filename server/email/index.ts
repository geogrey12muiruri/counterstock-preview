import { BRAND } from "@/lib/brand";
import type { EmailSender } from "./email-sender";
import { ConsoleEmailSender } from "./console-email-sender";
import { ResendEmailSender } from "./resend-email-sender";

let cached: EmailSender | null = null;

/**
 * Resolve email transport from env.
 * - RESEND_API_KEY set → Resend
 * - otherwise → console (dev/test); production without key fails sends
 */
export function getEmailSender(): EmailSender {
  if (cached) return cached;
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.EMAIL_FROM?.trim() || `${BRAND.name} <onboarding@resend.dev>`;
  if (apiKey) {
    cached = new ResendEmailSender(apiKey, from);
  } else {
    cached = new ConsoleEmailSender();
  }
  return cached;
}

/** Test hook — reset cached sender. */
export function resetEmailSenderForTests(): void {
  cached = null;
}

export function setEmailSenderForTests(sender: EmailSender): void {
  cached = sender;
}

export function buildVerificationEmail(params: {
  name: string;
  verifyUrl: string;
  expiresHours: number;
}): { subject: string; html: string; text: string } {
  const subject = `Verify your ${BRAND.name} email`;
  const text = [
    `Hi ${params.name},`,
    "",
    `Thanks for creating a ${BRAND.name} account. Please verify your email to activate your business and sign in.`,
    "",
    `Verify email: ${params.verifyUrl}`,
    "",
    `This link expires in ${params.expiresHours} hours. If you did not create this account, you can ignore this email.`,
    "",
    `— ${BRAND.name}`,
  ].join("\n");

  const html = `<!DOCTYPE html>
<html>
<body style="font-family: system-ui, sans-serif; line-height: 1.5; color: #0f172a;">
  <p>Hi ${escapeHtml(params.name)},</p>
  <p>Thanks for creating a <strong>${escapeHtml(BRAND.name)}</strong> account. Please verify your email to activate your business and sign in.</p>
  <p><a href="${escapeHtml(params.verifyUrl)}" style="display:inline-block;padding:10px 16px;background:#0f766e;color:#fff;text-decoration:none;border-radius:6px;">Verify email</a></p>
  <p style="font-size:14px;color:#475569;">Or paste this link into your browser:<br/>${escapeHtml(params.verifyUrl)}</p>
  <p style="font-size:14px;color:#475569;">This link expires in ${params.expiresHours} hours. If you did not create this account, you can ignore this email.</p>
  <p>— ${escapeHtml(BRAND.name)}</p>
</body>
</html>`;

  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildPasswordResetEmail(params: {
  name: string;
  resetUrl: string;
  expiresMinutes: number;
}): { subject: string; html: string; text: string } {
  const subject = `Reset your ${BRAND.name} password`;
  const text = [
    `Hi ${params.name},`,
    "",
    `We received a request to reset your ${BRAND.name} password.`,
    "",
    `Reset password: ${params.resetUrl}`,
    "",
    `This link expires in ${params.expiresMinutes} minutes. If you did not request a reset, you can ignore this email.`,
    "",
    `— ${BRAND.name}`,
  ].join("\n");

  const html = `<!DOCTYPE html>
<html>
<body style="font-family: system-ui, sans-serif; line-height: 1.5; color: #0f172a;">
  <p>Hi ${escapeHtml(params.name)},</p>
  <p>We received a request to reset your <strong>${escapeHtml(BRAND.name)}</strong> password.</p>
  <p><a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;padding:10px 16px;background:#0f766e;color:#fff;text-decoration:none;border-radius:6px;">Reset password</a></p>
  <p style="font-size:14px;color:#475569;">Or paste this link into your browser:<br/>${escapeHtml(params.resetUrl)}</p>
  <p style="font-size:14px;color:#475569;">This link expires in ${params.expiresMinutes} minutes. If you did not request a reset, you can ignore this email.</p>
  <p>— ${escapeHtml(BRAND.name)}</p>
</body>
</html>`;

  return { subject, html, text };
}

export function appBaseUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  return "http://localhost:3000";
}
