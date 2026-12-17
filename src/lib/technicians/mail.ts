import "server-only";
import { getTranslations } from "next-intl/server";
import { sendEmail } from "@/lib/notify/email";
import { adminEmails } from "@/lib/parts/mail";
import { createServiceClient } from "@/lib/supabase/service";

// E-mails for technician applications: a receipt to the applicant and a
// notice to admins when it is sent, and a status e-mail to the applicant when
// an admin moves it to the next step. Plain text; nothing is sent without SMTP.

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://repairnearme.dk").replace(/\/$/, "");
}

type App = { id: string; user_id: string; full_name: string; email: string; area: string; status: string };

async function load(id: string) {
  const db = createServiceClient();
  if (!db) return null;
  const { data } = await db.from("technician_applications").select("id, user_id, full_name, email, area, status").eq("id", id).maybeSingle();
  if (!data) return null;
  const { data: profile } = await db.from("profiles").select("preferred_locale").eq("id", data.user_id).maybeSingle();
  return { db, app: data as App, locale: (profile?.preferred_locale === "en" ? "en" : "da") as "da" | "en" };
}

/** After sending: a receipt to the applicant and a notice to every admin. */
export async function sendTechnicianApplicationMails(id: string): Promise<void> {
  const l = await load(id);
  if (!l) return;
  const t = await getTranslations({ locale: l.locale, namespace: "TechnicianMail" });
  const mine = await sendEmail(l.app.email, t("receivedSubject"), t("receivedBody", { name: l.app.full_name, url: `${siteUrl()}/${l.locale}/become-technician` }));
  if (mine.status === "failed") console.error("technician mail applicant", mine.error);
  const ta = await getTranslations({ locale: "da", namespace: "TechnicianMail" });
  for (const to of await adminEmails(l.db)) {
    const r = await sendEmail(to, ta("adminSubject", { name: l.app.full_name }),
      ta("adminBody", { name: l.app.full_name, area: l.app.area, url: `${siteUrl()}/da/admin/technicians/applications` }));
    if (r.status === "failed") console.error("technician mail admin", r.error);
  }
}

/** After an admin moved the application to another step. */
export async function sendTechnicianStatusMail(id: string): Promise<void> {
  const l = await load(id);
  if (!l) return;
  const t = await getTranslations({ locale: l.locale, namespace: "TechnicianMail" });
  const status = l.app.status as "interview" | "trial" | "approved" | "rejected";
  if (!["interview", "trial", "approved", "rejected"].includes(status)) return;
  const r = await sendEmail(l.app.email, t(`status.${status}.subject`),
    t(`status.${status}.body`, { name: l.app.full_name, url: `${siteUrl()}/${l.locale}/become-technician` }));
  if (r.status === "failed") console.error("technician status mail", r.error);
}
