import "server-only";
import { toE164 } from "@/lib/notify/sms-text";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { cancelPayment, capturePayment, createPayment, credentials } from "./mobilepay";
import { CAPTURE_STATUSES, paymentReference, toMobilePayPhone } from "./mobilepay-core";
import { PAYMENT_COLUMNS, type PaymentRow, syncPayment } from "./sync";

type Quote = { payable: boolean; reason: string | null; amount_ore: number | null; msn: string | null; credential_set: string | null; partner_id: string; job_reference: string; live_payment_id: string | null };

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://repairnearme.dk").replace(/\/$/, "");
}

/**
 * Starts (or resumes) the signed-in customer's MobilePay payment for a repair.
 * The database decides whether they may pay and how much. Returns the
 * MobilePay page to send them to, or a reason key for OnlinePayment.notice.
 */
export async function beginJobPayment(jobId: string, locale: string, method: "wallet" | "card" = "wallet"): Promise<{ url: string } | { reason: string }> {
  const supabase = await createClient();
  const db = createServiceClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.rpc("job_payment_quote", { p_job_id: jobId });
    const q = (data as Quote[] | null)?.[0];
    if (error || !q) return { reason: "error" };

    // An unfinished attempt: check it at MobilePay and send the customer back to it while it is open.
    if (!q.payable && q.reason === "live_payment" && q.live_payment_id && db) {
      const { data: live } = await db.from("repair_job_payments").select(PAYMENT_COLUMNS).eq("id", q.live_payment_id).maybeSingle();
      const row = live as PaymentRow | null;
      if (row?.state === "created" && (row.method ?? "wallet") !== method) {
        // The customer switched between MobilePay and card: drop the unfinished attempt and start again.
        await releaseJobReservation(jobId);
        continue;
      }
      if (row?.state === "created") {
        const synced = await syncPayment(row.reference);
        if (synced?.state === "created" && row.redirect_url) return { url: row.redirect_url };
        if (synced && synced.state !== "created") continue;
      }
      return { reason: "live" };
    }
    if (!q.payable || !q.amount_ore || !q.msn || !q.credential_set) return { reason: q.reason ?? "error" };
    const creds = await credentials(q.credential_set, q.msn);
    if (!creds || !db) return { reason: "not_configured" };

    const { data: job } = await supabase.from("repair_jobs").select("contact_phone").eq("id", jobId).maybeSingle();
    const { data: user } = await supabase.auth.getUser();
    const reference = paymentReference(q.job_reference);
    const ins = await db.from("repair_job_payments").insert({
      job_id: jobId, partner_id: q.partner_id, reference, msn: q.msn, credential_set: q.credential_set,
      environment: creds.env, amount_ore: q.amount_ore, created_by: user.user?.id ?? null, method,
    });
    if (ins.error) {
      console.error("payment insert failed", ins.error.code);
      return { reason: ins.error.code === "23505" ? "live" : "error" };
    }
    let redirectUrl: string | undefined;
    try {
      const shop = await supabase.from("partners").select("display_name").eq("id", q.partner_id).maybeSingle();
      const name = (shop.data?.display_name as string | undefined) ?? "RepairNearMe";
      const res = await createPayment(creds, {
        reference,
        amountOre: q.amount_ore,
        returnUrl: `${siteUrl()}/api/payments/mobilepay/return?ref=${reference}&locale=${locale}`,
        description: `${locale === "da" ? "Reparation" : "Repair"} ${q.job_reference} – ${name}`,
        phone: toMobilePayPhone(toE164(String(job?.contact_phone ?? ""))),
        method,
      });
      redirectUrl = res.redirectUrl;
    } catch (e) {
      console.error("mobilepay create failed", e instanceof Error ? e.message : "error");
    }
    if (!redirectUrl) {
      await db.rpc("record_job_payment_state", {
        p_reference: reference, p_state: "failed", p_authorized: 0, p_captured: 0, p_refunded: 0, p_cancelled: 0, p_error: "create failed",
      });
      return { reason: "error" };
    }
    await db.from("repair_job_payments").update({ redirect_url: redirectUrl }).eq("reference", reference);
    return { url: redirectUrl };
  }
  return { reason: "error" };
}

/** The repair's live (started or reserved) MobilePay payment, read back from MobilePay first. */
async function livePayment(jobId: string): Promise<PaymentRow | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data } = await db.from("repair_job_payments").select(PAYMENT_COLUMNS)
    .eq("job_id", jobId).in("state", ["created", "authorized"]).order("created_at", { ascending: false }).limit(1);
  const row = (data as PaymentRow[] | null)?.[0];
  if (!row) return null;
  const synced = await syncPayment(row.reference);
  const state = synced?.state ?? row.state;
  return state === "created" || state === "authorized" ? { ...row, state } : null;
}

/**
 * Releases the repair's MobilePay reservation, if it has one. Called by the
 * server after an action the database has already allowed: the shop declines,
 * the customer or an admin cancels, an admin moves the booking, or the price
 * changes. Returns false when a reservation could not be released.
 */
export async function releaseJobReservation(jobId: string): Promise<boolean> {
  const row = await livePayment(jobId);
  if (!row) return true;
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds || creds.env !== row.environment) return false;
  try {
    await cancelPayment(creds, row.reference);
  } catch (e) {
    console.error("mobilepay auto-release failed", e instanceof Error ? e.message : "error");
    await syncPayment(row.reference);
    return false;
  }
  await syncPayment(row.reference);
  return true;
}

/**
 * Takes the reserved money once the repair is completed (Danish rules: not
 * before the service is delivered). Only when the reserved amount still equals
 * the price due; otherwise the reservation is released so the customer can pay
 * the new price. Returns what happened, for the shop's notice.
 */
export async function captureJobIfDue(jobId: string): Promise<"captured" | "released" | "none" | "failed"> {
  const db = createServiceClient();
  if (!db) return "none";
  const { data: job } = await db.from("repair_jobs").select("status, paid_at").eq("id", jobId).maybeSingle();
  if (!job || job.paid_at || !(CAPTURE_STATUSES as readonly string[]).includes(String(job.status))) return "none";
  const row = await livePayment(jobId);
  if (!row || row.state !== "authorized") return "none";
  const due = await db.rpc("job_amount_due", { p_job_id: jobId });
  if (due.error || typeof due.data !== "number") return "failed";
  if (due.data !== row.amount_ore) return (await releaseJobReservation(jobId)) ? "released" : "failed";
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds || creds.env !== row.environment) return "failed";
  try {
    await capturePayment(creds, row.reference, row.amount_ore);
  } catch (e) {
    console.error("mobilepay auto-capture failed", e instanceof Error ? e.message : "error");
    await syncPayment(row.reference);
    return "failed";
  }
  const after = await syncPayment(row.reference);
  return after?.state === "captured" ? "captured" : "failed";
}

/** Releases the reservation when it no longer matches the price due (after a new price was approved). */
export async function releaseIfPriceChanged(jobId: string): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const row = await livePayment(jobId);
  if (!row) return;
  const due = await db.rpc("job_amount_due", { p_job_id: jobId });
  if (!due.error && typeof due.data === "number" && due.data !== row.amount_ore) await releaseJobReservation(jobId);
}
