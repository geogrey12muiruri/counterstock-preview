import { Resend } from "resend";
import type { EmailSender, SendEmailInput, SendEmailResult } from "./email-sender";

export class ResendEmailSender implements EmailSender {
  private readonly client: Resend;
  private readonly from: string;

  constructor(apiKey: string, from: string) {
    this.client = new Resend(apiKey);
    this.from = from;
  }

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    try {
      const result = await this.client.emails.send({
        from: this.from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
      });
      if (result.error) {
        console.error("[email:resend] send failed:", {
          name: result.error.name,
          message: result.error.message,
          from: this.from,
          to: input.to,
        });
        return { ok: false, error: "Could not send email." };
      }
      return { ok: true };
    } catch {
      console.error("[email:resend] send threw");
      return { ok: false, error: "Could not send email." };
    }
  }
}
