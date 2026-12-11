"use server";

import { revalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { getUserAccess } from "@/lib/auth/access";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { cancelPayment, capturePayment, credentials, keySecret, refundPayment, registerWebhook } from "./mobilepay";
import { beginJobPayment } from "./flow";
import { cleanKey, sealKeys } from "./key-box";
import { CAPTURE_STATUSES, paymentActions, type PaymentState } from "./mobilepay-core";
import { PAYMENT_COLUMNS, type PaymentRow, syncPayment } from "./sync";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://repairnearme.dk").replace(/\/$/, "");
}

function back(locale: ReturnType<typeof toLocale>, jobId: string, pay: string) {
  revalidatePath(`/${locale}/booking`);
  return redirect({ href: { pathname: "/booking", query: { id: jobId, pay } }, locale });
}

/**
 * Customer: pay for a repair with MobilePay. The database decides whether the
 * caller may pay and how much; the server creates the payment at MobilePay and
 * sends the customer there. Money is only reserved until the repair is done.
 */
export async function startJobPayment(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  if (!UUID.test(jobId)) return redirect({ href: "/", locale });
  const r = await beginJobPayment(jobId, locale, formData.get("method") === "card" ? "card" : "wallet");
  if ("url" in r) nextRedirect(r.url);
  return back(locale, jobId, r.reason);
}

/** Anyone who can see the booking: read the payment's latest state from MobilePay. */
export async function checkJobPayment(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const paymentId = String(formData.get("paymentId") ?? "");
  if (!UUID.test(jobId) || !UUID.test(paymentId)) return redirect({ href: "/", locale });
  const supabase = await createClient();
  // RLS: only the customer, the shop and admins can read it.
  const { data } = await supabase.from("repair_job_payments").select("reference, job_id").eq("id", paymentId).maybeSingle();
  if (!data || data.job_id !== jobId) return back(locale, jobId, "error");
  const r = await syncPayment(String(data.reference));
  return back(locale, jobId, r ? `state_${r.state}` : "error");
}

/** Shop or admin: capture (take the money), cancel the reservation, or refund. */
export async function manageJobPayment(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const jobId = String(formData.get("jobId") ?? "");
  const paymentId = String(formData.get("paymentId") ?? "");
  const op = String(formData.get("op") ?? "");
  if (!UUID.test(jobId) || !UUID.test(paymentId) || !["capture", "cancel", "refund"].includes(op)) return redirect({ href: "/", locale });
  const supabase = await createClient();
  const allowed = await supabase.rpc("can_manage_job_payment", { p_payment_id: paymentId });
  if (allowed.error || allowed.data !== true) return back(locale, jobId, "error");
  const db = createServiceClient();
  if (!db) return back(locale, jobId, "not_configured");
  // Read the latest state first, so we act on what MobilePay says now.
  const { data } = await db.from("repair_job_payments").select(PAYMENT_COLUMNS).eq("id", paymentId).maybeSingle();
  const row = data as PaymentRow | null;
  if (!row || row.job_id !== jobId) return back(locale, jobId, "error");
  const synced = await syncPayment(row.reference);
  const { data: job } = await db.from("repair_jobs").select("status").eq("id", jobId).maybeSingle();
  const done = (CAPTURE_STATUSES as readonly string[]).includes(String(job?.status ?? ""));
  const can = paymentActions((synced?.state ?? row.state) as PaymentState, done);
  if (!can[op as keyof typeof can]) return back(locale, jobId, `not_${op}`);
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds || creds.env !== row.environment) return back(locale, jobId, "not_configured");
  try {
    if (op === "capture") await capturePayment(creds, row.reference, row.amount_ore);
    else if (op === "cancel") await cancelPayment(creds, row.reference);
    else await refundPayment(creds, row.reference, row.captured_ore - row.refunded_ore);
  } catch (e) {
    console.error(`mobilepay ${op} failed`, e instanceof Error ? e.message : "error");
    await syncPayment(row.reference);
    return back(locale, jobId, `${op}_failed`);
  }
  const after = await syncPayment(row.reference);
  return back(locale, jobId, after ? `state_${after.state}` : "error");
}

/** Admin: switch MobilePay on/off for a shop and set its MSN. */
export async function savePaymentSettings(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const partnerId = String(formData.get("partnerId") ?? "");
  if (!UUID.test(partnerId)) return redirect({ href: "/admin/payments", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_payment_settings", {
    p_partner_id: partnerId,
    p_enabled: formData.get("enabled") === "true",
    p_msn: String(formData.get("msn") ?? "").replace(/\s/g, ""),
    p_credential_set: String(formData.get("credentialSet") ?? "main"),
  });
  if (error) console.error("payment settings failed", error.code);
  revalidatePath(`/${locale}/admin/payments`);
  return redirect({ href: { pathname: "/admin/payments", query: { saved: error ? "0" : "1" } }, locale });
}

/** Admin: ask MobilePay to tell this site when a shop's payments change. */
export async function registerPaymentWebhook(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const partnerId = String(formData.get("partnerId") ?? "");
  if (!UUID.test(partnerId)) return redirect({ href: "/admin/payments", locale });
  const me = await getUserAccess();
  if (!me?.access.platformRoles.includes("admin")) return redirect({ href: "/", locale });
  const supabase = await createClient();
  const { data } = await supabase.from("partner_payment_settings").select("mobilepay_msn, credential_set").eq("partner_id", partnerId).maybeSingle();
  let result = "0";
  const creds = data?.mobilepay_msn ? await credentials(String(data.credential_set), String(data.mobilepay_msn)) : null;
  if (creds) {
    try {
      await registerWebhook(creds, `${siteUrl()}/api/payments/mobilepay/webhook`);
      result = "1";
    } catch (e) {
      console.error("webhook register failed", e instanceof Error ? e.message : "error");
      // 409: already registered for this URL.
      if (e instanceof Error && / 409/.test(e.message)) result = "1";
    }
  }
  revalidatePath(`/${locale}/admin/payments`);
  return redirect({ href: { pathname: "/admin/payments", query: { webhook: result } }, locale });
}

/**
 * Admin: save MobilePay API keys on the site (for when nobody can reach the
 * server). They are encrypted here before they reach the database and can
 * never be read back through the site. The database checks the caller is an admin.
 */
export async function savePaymentKeys(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const set = String(formData.get("credentialSet") ?? "main").trim().toLowerCase();
  const clientId = cleanKey(formData.get("clientId"));
  const clientSecret = cleanKey(formData.get("clientSecret"));
  const subscriptionKey = cleanKey(formData.get("subscriptionKey"));
  const done = (keys: string) => {
    revalidatePath(`/${locale}/admin/payments`);
    return redirect({ href: { pathname: "/admin/payments", query: { keys } }, locale });
  };
  if (!/^[a-z0-9_]{1,32}$/.test(set) || !clientId || !clientSecret || !subscriptionKey) return done("invalid");
  const secret = keySecret();
  if (secret.length < 32) return done("no_secret");
  const box = sealKeys({ clientId, clientSecret, subscriptionKey }, secret);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_payment_credentials", {
    p_credential_set: set, p_ciphertext: box, p_client_id_hint: clientId.slice(-4),
  });
  if (error) console.error("payment keys save failed", error.code);
  return done(error ? "failed" : "saved");
}

/** Admin: remove keys saved on the site. */
export async function deletePaymentKeys(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const set = String(formData.get("credentialSet") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_payment_credentials", { p_credential_set: set });
  if (error) console.error("payment keys delete failed", error.code);
  revalidatePath(`/${locale}/admin/payments`);
  return redirect({ href: { pathname: "/admin/payments", query: { keys: error ? "failed" : "deleted" } }, locale });
}
