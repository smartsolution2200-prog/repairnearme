import "server-only";
import { after } from "next/server";
import { getTranslations } from "next-intl/server";
import { sendEmail } from "@/lib/notify/email";
import { adminEmails } from "@/lib/parts/mail";
import { siteBaseUrl } from "@/lib/site";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * E-mails about repair requests. The addresses are read with the server's own
 * key and never reach a customer or a professional. Each notice is sent once;
 * without SMTP or the key nothing is sent.
 */
function later(what: string, run: () => Promise<void>): void {
  after(() => run().catch((e) => console.error(`${what} failed`, e instanceof Error ? e.message : "error")));
}

/** A new request waits for review: tell the admins. */
export function notifyNewTask(taskId: string): void {
  later("new request notice", async () => {
    const db = createServiceClient();
    if (!db) return;
    const [{ data }, to, t] = await Promise.all([
      db.from("repair_tasks").select("device_model, postcode, city").eq("id", taskId).maybeSingle(),
      adminEmails(db),
      getTranslations({ locale: "da", namespace: "TaskMail" }),
    ]);
    if (!data) return;
    const v = { title: data.device_model as string, area: [data.postcode, data.city].filter(Boolean).join(" "), url: `${siteBaseUrl()}/da/admin/tasks` };
    for (const email of to) await sendEmail(email, t("adminSubject", v), t("adminBody", v));
  });
}

/** The request is approved: tell the professionals who match its repair and area. */
export function notifyMatches(taskId: string): void {
  later("request match notice", async () => {
    const db = createServiceClient();
    if (!db) return;
    const { data, error } = await db.rpc("claim_task_match_emails", { p_task_id: taskId });
    if (error) console.error("request match lookup failed", error.code);
    const t = await getTranslations({ locale: "da", namespace: "TaskMail" });
    for (const row of (data ?? []) as { email: string; category_da: string; area: string }[]) {
      const v = { category: row.category_da, area: row.area || "Danmark", url: `${siteBaseUrl()}/da/partner` };
      const r = await sendEmail(row.email, t("matchSubject", v), t("matchBody", v));
      if (r.status === "failed") console.error("request match e-mail failed", r.error);
    }
  });
}

/** A professional sent an offer: tell the customer. */
export function notifyOffer(offerId: number): void {
  later("offer notice", async () => {
    const db = createServiceClient();
    if (!db) return;
    const { data, error } = await db.rpc("claim_task_offer_email", { p_offer_id: offerId });
    if (error) console.error("offer notice lookup failed", error.code);
    const row = (data as { email: string; locale: string; title: string }[] | null)?.[0];
    if (!row) return;
    const locale = row.locale === "en" ? "en" : "da";
    const t = await getTranslations({ locale, namespace: "TaskMail" });
    const v = { title: row.title, url: `${siteBaseUrl()}/${locale}/tasks` };
    const r = await sendEmail(row.email, t("offerSubject", v), t("offerBody", v));
    if (r.status === "failed") console.error("offer e-mail failed", r.error);
  });
}
