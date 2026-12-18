import "server-only";
import { after } from "next/server";
import { getTranslations } from "next-intl/server";
import { sendEmail } from "@/lib/notify/email";
import { sendSms } from "@/lib/notify/sms";
import { adminEmails } from "@/lib/parts/mail";
import { captureJobIfDue } from "@/lib/payments/flow";
import { siteBaseUrl } from "@/lib/site";
import { createServiceClient } from "@/lib/supabase/service";
import { type KioskAction, showCode } from "./codes";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

type Job = {
  reference: string; device_model: string | null; customer_id: string; contact_phone: string; partner_id: string; paid_at: string | null;
  partner: One<{ display_name: string; email: string | null; phone: string | null }>; category: One<{ name_da: string; name_en: string }>;
};
type Row = {
  due_at: string | null; customer_code: string; job: One<Job>;
  point: One<{ name: string; street: string; postcode: string; city: string; hours_note: string | null }>;
};

/**
 * After the database took a kiosk step: settles the online payment when the
 * repaired device is back, and tells the people concerned. A device handed in
 * goes to the shop's technicians and every admin; the customer hears about
 * each step. Every notice is written to the notification log.
 */
export async function afterKioskStep(jobId: string, action: KioskAction): Promise<void> {
  if (action === "receive_repaired" || action === "hand_out") await captureJobIfDue(jobId);
  after(() => notify(jobId, action).catch((e) => console.error("kiosk notice failed", e instanceof Error ? e.message : "error")));
}

async function notify(jobId: string, action: KioskAction): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const { data, error } = await db.from("kiosk_handovers")
    .select("due_at, customer_code, point:collection_points(name, street, postcode, city, hours_note), job:repair_jobs(reference, device_model, customer_id, contact_phone, partner_id, paid_at, partner:partners(display_name, email, phone), category:service_categories(name_da, name_en))")
    .eq("job_id", jobId).maybeSingle();
  if (error) console.error("kiosk notice load failed", error.code);
  const row = data as unknown as Row | null;
  const job = row ? one(row.job) : null;
  const point = row ? one(row.point) : null;
  if (!row || !job || !point) return;
  const shop = one(job.partner);
  const category = one(job.category);
  const base = siteBaseUrl();

  const text = async (locale: "da" | "en", key: string) => {
    const t = await getTranslations({ locale, namespace: "KioskMail" });
    const due = row.due_at
      ? new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" }).format(new Date(row.due_at))
      : "";
    const v = {
      ref: job.reference, shop: shop?.display_name ?? "", kiosk: point.name, address: `${point.street}, ${point.postcode} ${point.city}`,
      device: job.device_model ?? (locale === "da" ? category?.name_da : category?.name_en) ?? "", due, code: showCode(row.customer_code),
    };
    const extra = key === "receive_repaired" ? `${point.hours_note ? ` (${point.hours_note})` : ""}${job.paid_at ? "" : ` ${t("unpaid")}`}` : "";
    return { subject: t(`${key}.subject`, v), body: `${t(`${key}.body`, v)}${extra}`, footer: t("footer") };
  };
  const send = async (audience: "customer" | "shop" | "admin", m: { subject: string; body: string; footer: string }, email: string | null, phone: string | null, url: string) => {
    for (const [channel, to] of [["email", email], ["sms", phone]] as const) {
      if (!to) continue;
      const r = channel === "email" ? await sendEmail(to, m.subject, `${m.body}\n\n${url}\n\n${m.footer}`) : await sendSms(to, m.body);
      const masked = channel === "email" ? `${to[0]}…${to.slice(to.lastIndexOf("@"))}`.slice(0, 40) : `…${to.replace(/\D/g, "").slice(-4)}`;
      const log = await db.from("notification_log").insert({
        job_id: jobId, event: `kiosk_${action}`, channel, audience, recipient: masked, status: r.status, provider_id: r.providerId ?? null, error: r.error ?? null,
      });
      if (log.error) console.error("kiosk notice log failed", log.error.code);
      if (r.status === "failed") console.error("kiosk notice not sent", audience, channel, r.error);
    }
  };

  if (action === "receive") {
    const m = await text("da", "receive_shop");
    await send("shop", m, shop?.email ?? null, shop?.phone ?? null, `${base}/da/partner/jobs?id=${job.partner_id}`);
    for (const to of await adminEmails(db)) await send("admin", m, to, null, `${base}/da/admin/kiosks`);
  }
  const [{ data: profile }, { data: user }] = await Promise.all([
    db.from("profiles").select("preferred_locale").eq("id", job.customer_id).maybeSingle(),
    db.auth.admin.getUserById(job.customer_id),
  ]);
  const locale = profile?.preferred_locale === "en" ? "en" : "da";
  await send("customer", await text(locale, action), user?.user?.email ?? null, job.contact_phone, `${base}/${locale}/booking?id=${jobId}`);
}
