import "server-only";
import nodemailer from "nodemailer";

type SendResult = { status: "sent" | "failed" | "skipped"; providerId?: string; error?: string };

/**
 * Sends one email over SMTP (plain text, with an optional HTML version and
 * optional attachments, e.g. an invoice PDF).
 * Settings come only from the hosting
 * environment (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, optional
 * SMTP_FROM). Without them nothing is sent.
 */
export type EmailAttachment = { filename: string; content: Uint8Array; contentType: string };

export async function sendEmail(to: string, subject: string, text: string, html?: string, attachments?: EmailAttachment[]): Promise<SendResult> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return { status: "skipped", error: "email not configured" };
  const port = Number(process.env.SMTP_PORT || 587);
  try {
    const transport = nodemailer.createTransport({
      host, port, secure: port === 465, auth: { user, pass },
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
      disableFileAccess: true, disableUrlAccess: true,
    });
    const info = await transport.sendMail({
      from: { name: "RepairNearMe", address: process.env.SMTP_FROM || user },
      to, subject: subject.replace(/[\r\n]+/g, " ").slice(0, 150), text, ...(html ? { html } : {}),
      ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content), contentType: a.contentType })) } : {}),
    });
    return { status: "sent", providerId: String(info.messageId ?? "").slice(0, 100) || undefined };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 200) : "send failed" };
  }
}
