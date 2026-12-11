import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { MobilePayError, credentials, getPayment } from "./mobilepay";
import { toPaymentState } from "./mobilepay-core";

export type PaymentRow = {
  id: string; job_id: string; partner_id: string; reference: string; msn: string; credential_set: string;
  environment: "test" | "production"; amount_ore: number; state: string; captured_ore: number; refunded_ore: number;
  redirect_url: string | null; created_at: string; method?: "wallet" | "card";
};

export const PAYMENT_COLUMNS = "id, job_id, partner_id, reference, msn, credential_set, environment, amount_ore, state, captured_ore, refunded_ore, redirect_url, created_at, method";

/**
 * Reads a payment back from MobilePay and stores what MobilePay says. This is
 * the only way a payment state changes: nothing a browser or webhook sends is
 * trusted on its own. Returns the new state, or null when it could not check.
 */
export async function syncPayment(reference: string): Promise<{ state: string; jobId: string } | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data } = await db.from("repair_job_payments").select(PAYMENT_COLUMNS).eq("reference", reference).maybeSingle();
  const row = data as PaymentRow | null;
  if (!row) return null;
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds || creds.env !== row.environment) return { state: row.state, jobId: row.job_id };
  try {
    const remote = await getPayment(creds, reference);
    const { state, amounts } = toPaymentState(remote);
    const { error } = await db.rpc("record_job_payment_state", {
      p_reference: reference, p_state: state, p_authorized: amounts.authorized, p_captured: amounts.captured,
      p_refunded: amounts.refunded, p_cancelled: amounts.cancelled, p_error: null,
    });
    if (error) console.error("payment record failed", error.code);
    return { state, jobId: row.job_id };
  } catch (e) {
    // MobilePay has no such payment: the attempt never reached it, so it can't block a new one.
    if (e instanceof MobilePayError && e.status === 404 && row.state === "created") {
      await db.rpc("record_job_payment_state", {
        p_reference: reference, p_state: "failed", p_authorized: 0, p_captured: 0, p_refunded: 0, p_cancelled: 0, p_error: "not found at MobilePay",
      });
      return { state: "failed", jobId: row.job_id };
    }
    console.error("payment sync failed", e instanceof Error ? e.message : "error");
    return { state: row.state, jobId: row.job_id };
  }
}
