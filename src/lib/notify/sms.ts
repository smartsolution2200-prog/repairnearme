import "server-only";
import { after } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { type SmsEvent, toE164 } from "./sms-text";
import { sendEmail } from "./email";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type SendResult = { status: "sent" | "failed" | "skipped"; providerId?: string; error?: string };

/**
 * Sends one text through the configured provider. Credentials come only from
 * the hosting environment (SMS_PROVIDER=smsgate, SMSGATE_USERNAME,
 * SMSGATE_PASSWORD, optional SMSGATE_API_URL). Without them nothing is sent.
 */
export async function sendSms(phone: string, text: string): Promise<SendResult> {
  const to = toE164(phone);
  if (!to) return { status: "skipped", error: "bad phone number" };
  const provider = process.env.SMS_PROVIDER;
  if (provider !== "smsgate") return { status: "skipped", error: "sms not configured" };
  const user = process.env.SMSGATE_USERNAME;
  const pass = process.env.SMSGATE_PASSWORD;
  if (!user || !pass) return { status: "skipped", error: "sms not configured" };
  const url = process.env.SMSGATE_API_URL || "https://api.sms-gate.app/3rdparty/v1/messages";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64") },
      body: JSON.stringify({ textMessage: { text }, phoneNumbers: [to] }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return { status: "failed", error: `provider answered ${res.status}` };
    const body = (await res.json().catch(() => ({}))) as { id?: string };
    return { status: "sent", providerId: body.id ? String(body.id) : undefined };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.name : "request failed" };
  }
}

/**
 * After a booking change: asks the database who should get a text (it checks
 * the caller is part of the booking and skips repeats), then sends it after
 * the response so the page never waits for the provider.
 */
export async function notifyJob(supabase: Supabase, jobId: string, event: SmsEvent): Promise<void> {
  const { data, error } = await supabase.rpc("claim_job_notification", { p_job_id: jobId, p_event: event });
  await emailJob(supabase, jobId, event);
  if (error) {
    console.error("sms claim failed", error.code);
    return;
  }
  const row = (data as { notification_id: number; phone: string; locale: string; reference: string; shop_name: string | null }[] | null)?.[0];
  if (!row) return;
  const locale = row.locale === "en" ? "en" : "da";
  const t = await getTranslations({ locale, namespace: "Sms" });
  const text = t(event, { ref: row.reference, shop: row.shop_name ?? "" });
  after(async () => {
    const result = await sendSms(row.phone, text);
    if (result.status !== "sent") console.error("sms not sent", event, result.status, result.error);
    const done = await supabase.rpc("finish_job_notification", {
      p_notification_id: row.notification_id, p_status: result.status, p_provider_id: result.providerId ?? null, p_error: result.error ?? null,
    });
    if (done.error) console.error("sms finish failed", done.error.code);
  });
}

/** The same notice by email: shop address for shop events, login email for the customer. */
async function emailJob(supabase: Supabase, jobId: string, event: SmsEvent): Promise<void> {
  const { data, error } = await supabase.rpc("claim_job_email", { p_job_id: jobId, p_event: event });
  if (error) {
    console.error("email claim failed", error.code);
    return;
  }
  const row = (data as { notification_id: number; email: string; locale: string; reference: string; shop_name: string | null }[] | null)?.[0];
  if (!row) return;
  const locale = row.locale === "en" ? "en" : "da";
  const t = await getTranslations({ locale, namespace: "Sms" });
  const te = await getTranslations({ locale, namespace: "Email" });
  const text = `${t(event, { ref: row.reference, shop: row.shop_name ?? "" })}\n\n${te("footer")}`;
  after(async () => {
    const result = await sendEmail(row.email, te("subject", { ref: row.reference }), text);
    if (result.status !== "sent") console.error("email not sent", event, result.status, result.error);
    const done = await supabase.rpc("finish_job_notification", {
      p_notification_id: row.notification_id, p_status: result.status, p_provider_id: result.providerId ?? null, p_error: result.error ?? null,
    });
    if (done.error) console.error("email finish failed", done.error.code);
  });
}
