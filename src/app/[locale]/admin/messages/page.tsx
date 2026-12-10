import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { FormMessage } from "@/components/auth/FormParts";

type Row = {
  id: number; job_id: string; sender_kind: "customer" | "partner" | "admin"; body: string; created_at: string;
  repair_jobs: { reference: string; partners: { display_name: string } | null } | null;
};

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/messages">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "AdminMessages" });
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminMessagesPage({ params }: PageProps<"/[locale]/admin/messages">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminMessages" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminMessages locale={locale} />
      </Suspense>
    </div>
  );
}

async function AdminMessages({ locale }: { locale: Locale }) {
  // Server-side check: non-admins get a 404. Row security lets only admins read every message.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "AdminMessages" });
  const supabase = await createClient();
  const { data, error } = await supabase.from("repair_job_messages")
    .select("id, job_id, sender_kind, body, created_at, repair_jobs(reference, partners(display_name))")
    .order("id", { ascending: false }).limit(200);
  if (error) console.error("admin messages load failed", error.code);
  const rows = (data ?? []) as unknown as Row[];
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  return (
    <>
      <p><Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link></p>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {error ? <FormMessage tone="error">{t("error")}</FormMessage> : null}
      {rows.length ? (
        <ul className="flex flex-col gap-2">
          {rows.map((m) => (
            <li key={m.id} className="flex min-w-0 flex-col gap-1 rounded-card border border-border p-4">
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <span className="rounded-full border border-border px-2 font-semibold text-foreground">{t(`from.${m.sender_kind}`)}</span>
                {m.repair_jobs?.partners?.display_name ? <span>{m.repair_jobs.partners.display_name}</span> : null}
                <time dateTime={m.created_at}>{when.format(new Date(m.created_at))}</time>
              </p>
              <p className="whitespace-pre-line break-words">{m.body}</p>
              <Link href={{ pathname: "/booking", query: { id: m.job_id } }} className="self-start text-sm font-semibold text-primary underline">
                {t("open", { reference: m.repair_jobs?.reference ?? "" })}
              </Link>
            </li>
          ))}
        </ul>
      ) : error ? null : <p className="rounded-card border border-border p-4 text-muted">{t("empty")}</p>}
    </>
  );
}
