import "server-only";
import type { Locale } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import type { JobStatus, QuoteStatus, ServiceType } from "./status";

export type JobMessage = { id: number; sender_kind: "customer" | "partner" | "admin"; body: string; created_at: string };

export type JobReview = { id: number; rating: number; comment: string | null; hidden: boolean; created_at: string };

export type Quote = { id: number; amountOre: number; note: string | null; status: QuoteStatus; createdAt: string; decidedAt: string | null };

export type JobRow = {
  id: string;
  reference: string;
  partnerId: string;
  customerId: string;
  category: string;
  brand: string | null;
  deviceModel: string | null;
  problem: string;
  serviceType: ServiceType;
  preferredTime: string | null;
  contactName: string;
  contactPhone: string;
  street: string | null;
  postcode: string | null;
  city: string | null;
  quotedPriceOre: number | null;
  approvedPriceOre: number | null;
  /** Prices sent by the shop, newest first. */
  quotes: Quote[];
  status: JobStatus;
  statusChangedAt: string;
  partnerNote: string | null;
  createdAt: string;
  /** The technician who has the job, if the shop uses that. */
  technicianId: string | null;
};

export const JOB_SELECT =
  "id, reference, partner_id, customer_id, device_model, problem_description, service_type, preferred_time, contact_name, contact_phone, street, postcode, city, quoted_price_ore, approved_price_ore, status, status_changed_at, partner_note, created_at, technician_id, category:service_categories(name_da, name_en), brand:brands(name_da, name_en), quotes:repair_job_quotes(id, amount_ore, note, status, created_at, decided_at)";

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { name_da?: string; name_en?: string } | null;

export function toJob(r: Record<string, unknown>, locale: Locale): JobRow {
  const name = (v: unknown) => {
    const o = one(v);
    return o ? ((locale === "da" ? o.name_da : o.name_en) ?? null) : null;
  };
  return {
    id: r.id as string,
    reference: r.reference as string,
    partnerId: r.partner_id as string,
    customerId: r.customer_id as string,
    category: name(r.category) ?? "",
    brand: name(r.brand),
    deviceModel: (r.device_model as string | null) ?? null,
    problem: r.problem_description as string,
    serviceType: r.service_type as ServiceType,
    preferredTime: (r.preferred_time as string | null) ?? null,
    contactName: r.contact_name as string,
    contactPhone: r.contact_phone as string,
    street: (r.street as string | null) ?? null,
    postcode: (r.postcode as string | null) ?? null,
    city: (r.city as string | null) ?? null,
    quotedPriceOre: (r.quoted_price_ore as number | null) ?? null,
    approvedPriceOre: (r.approved_price_ore as number | null) ?? null,
    quotes: ((r.quotes as Record<string, unknown>[] | null) ?? [])
      .map((q) => ({
        id: Number(q.id),
        amountOre: q.amount_ore as number,
        note: (q.note as string | null) ?? null,
        status: q.status as QuoteStatus,
        createdAt: q.created_at as string,
        decidedAt: (q.decided_at as string | null) ?? null,
      }))
      .sort((a, b) => b.id - a.id),
    status: r.status as JobStatus,
    statusChangedAt: r.status_changed_at as string,
    partnerNote: (r.partner_note as string | null) ?? null,
    createdAt: r.created_at as string,
    technicianId: (r.technician_id as string | null) ?? null,
  };
}

/** One job the signed-in user may see (RLS decides), or null. */
export async function loadJob(id: string, locale: Locale) {
  const supabase = await createClient();
  const [job, history, messages, review] = await Promise.all([
    supabase.from("repair_jobs").select(JOB_SELECT).eq("id", id).maybeSingle(),
    supabase
      .from("repair_job_status_history")
      .select("status, actor_kind, note, created_at")
      .eq("job_id", id)
      .order("id"),
    supabase.from("repair_job_messages").select("id, sender_kind, body, created_at").eq("job_id", id).order("id"),
    supabase.from("partner_reviews").select("id, rating, comment, hidden, created_at").eq("job_id", id).maybeSingle(),
  ]);
  if (job.error || history.error || messages.error || review.error) {
    console.error("job load failed", job.error?.code, history.error?.code, messages.error?.code, review.error?.code);
    return { error: true as const };
  }
  if (!job.data) return { job: null };
  return {
    job: toJob(job.data as Record<string, unknown>, locale),
    history: (history.data ?? []) as { status: JobStatus; actor_kind: string; note: string | null; created_at: string }[],
    messages: (messages.data ?? []) as JobMessage[],
    review: (review.data ?? null) as JobReview | null,
  };
}

export function dateTimeFormat(locale: Locale) {
  return new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Copenhagen",
  });
}
