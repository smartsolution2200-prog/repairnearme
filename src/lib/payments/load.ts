import "server-only";
import { createClient } from "@/lib/supabase/server";

export type JobPaymentView = {
  id: string; reference: string; environment: "test" | "production"; amount_ore: number; state: string;
  captured_ore: number; refunded_ore: number; created_at: string; method: "wallet" | "card";
};

export type OnlinePayment = {
  /** The shop takes MobilePay (or a payment already exists). */
  enabled: boolean;
  payments: JobPaymentView[];
  /** Customer only: what they can pay now, or why not. */
  quote: { payable: boolean; reason: string | null; amountOre: number | null } | null;
};

/** Online payment info for a booking page. Row rules decide what each viewer sees. */
export async function loadOnlinePayment(jobId: string, partnerId: string, isCustomer: boolean): Promise<OnlinePayment> {
  const supabase = await createClient();
  const [pays, quote, settings] = await Promise.all([
    supabase.from("repair_job_payments")
      .select("id, reference, environment, amount_ore, state, captured_ore, refunded_ore, created_at, method")
      .eq("job_id", jobId).order("created_at", { ascending: false }).limit(10),
    isCustomer ? supabase.rpc("job_payment_quote", { p_job_id: jobId }) : Promise.resolve({ data: null, error: null }),
    isCustomer ? Promise.resolve({ data: null }) :
      supabase.from("partner_payment_settings").select("mobilepay_enabled").eq("partner_id", partnerId).maybeSingle(),
  ]);
  const payments = (pays.data ?? []) as JobPaymentView[];
  const q = (quote.data as { payable: boolean; reason: string | null; amount_ore: number | null }[] | null)?.[0] ?? null;
  const enabled = payments.length > 0 ||
    (isCustomer ? !!q && q.reason !== "not_enabled" && q.reason !== "not_customer" : settings.data?.mobilepay_enabled === true);
  return { enabled, payments, quote: q ? { payable: q.payable, reason: q.reason, amountOre: q.amount_ore } : null };
}
