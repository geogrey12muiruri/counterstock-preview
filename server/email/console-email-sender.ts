import type { EmailSender, SendEmailInput, SendEmailResult } from "./email-sender";

/**
 * Dev/test transport: never prints raw tokens in production.
 * In development/test, logs a redacted notice; optionally includes verify URL
 * only when NODE_ENV is development or test.
 */
export class ConsoleEmailSender implements EmailSender {
  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const env = process.env.NODE_ENV ?? "development";
    if (env === "production") {
      console.error(
        "[email] RESEND_API_KEY missing — cannot send email in production.",
      );
      return { ok: false, error: "Email delivery is not configured." };
    }

    // Safe local DX: subject + recipient only. Body may contain tokens — log
    // text in development so verify links work without Resend.
    console.info(`[email:dev] to=${input.to} subject=${input.subject}`);
    if (env === "development" || env === "test") {
      console.info(`[email:dev] text=\n${input.text}`);
    }
    return { ok: true };
  }
}
