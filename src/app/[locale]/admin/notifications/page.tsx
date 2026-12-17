import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { Link } from "@/i18n/navigation";

type Row = { id: number; job_id: string | null; event: string; channel: string; audience: string; recipient: string | null; status: string; error: string | null; created_at: string };

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/notifications">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminNotifications" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminNotificationsPage({ params }: PageProps<"/[locale]/admin/notifications">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminNotifications">
      <Body locale={locale} />
    </AdminShell>
  );
}

async function Body({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "AdminNotifications" });
  const supabase = await createClient();
  const { data } = await supabase.from("notification_log")
    .select("id, job_id, event, channel, audience, recipient, status, error, created_at").order("id", { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  return (
    <>
      <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4 text-sm">{t("setup")}</p>
      {rows.length ? (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
              <span>{when.format(new Date(r.created_at))} · {r.channel === "email" ? "Email" : "SMS"} · {r.audience} · {r.event} {r.recipient ?? ""}</span>
              <span className="flex gap-3">
                <span className={r.status === "failed" ? "font-semibold text-red-700" : "font-semibold"}>{r.status}{r.error ? `: ${r.error}` : ""}</span>
                {r.job_id ? <Link href={{ pathname: "/booking", query: { id: r.job_id } }} className="text-primary underline">{t("job")}</Link> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">{t("empty")}</p>}
    </>
  );
}
