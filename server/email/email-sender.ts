/**
 * Application email port — auth depends on this, not Resend directly.
 */

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type SendEmailResult =
  | { ok: true }
  | { ok: false; error: string };

export interface EmailSender {
  send(input: SendEmailInput): Promise<SendEmailResult>;
}
