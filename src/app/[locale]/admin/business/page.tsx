import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat } from "@/lib/jobs/load";
import { FormMessage } from "@/components/auth/FormParts";

const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";

type Row = {
  id: string; name: string; cvr: string; street: string; postcode: string; city: string; invoice_email: string; created_at: string;
  members: { count: number }[]; jobs: { count: number }[];
};

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/business">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Business" });
  return { title: t("adminTitle"), robots: { index: false } };
}

export default async function AdminBusinessPage({ params, searchParams }: PageProps<"/[locale]/admin/business">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Business" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminBusiness locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminBusiness({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Server-side check: non-admins get a 404. The database (RLS) checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "Business" });
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("business_accounts")
    .select("id, name, cvr, street, postcode, city, invoice_email, created_at, members:business_employees(count), jobs:repair_jobs(count)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) console.error("admin companies load failed", error.code);
  const needle = q.toLocaleLowerCase(locale);
  const rows = ((data ?? []) as Row[]).filter(
    (r) => !needle || [r.name, r.cvr, r.invoice_email].some((v) => v.toLocaleLowerCase(locale).includes(needle)),
  );
  const date = dateTimeFormat(locale);

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("adminTitle")}</h1>
      <p className="text-muted">{t("adminIntro")}</p>
      {error ? <FormMessage tone="error">{t("pageErrors.generic")}</FormMessage> : null}
      <form role="search" action="" className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1.5">
          <label htmlFor="company-q" className="text-sm font-semibold">{t("adminSearch")}</label>
          <input id="company-q" name="q" type="search" defaultValue={q} maxLength={100} className={INPUT} />
        </div>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover">
          {t("search")}
        </button>
      </form>
      {rows.length ? (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id} className="flex min-w-0 flex-col gap-1 rounded-card border border-border p-4">
              <p className="break-words font-semibold">{r.name}</p>
              <p className="break-words text-sm">{t("cvrLine", { cvr: r.cvr })} · {r.street}, {r.postcode} {r.city}</p>
              <p className="break-all text-sm">{t("invoiceLine", { email: r.invoice_email })}</p>
              <p className="text-sm text-muted">
                {t("adminCounts", { members: r.members?.[0]?.count ?? 0, jobs: r.jobs?.[0]?.count ?? 0, date: date.format(new Date(r.created_at)) })}
              </p>
              <Link href={{ pathname: "/admin/audit", query: { entity: r.id } }} className="self-start text-sm text-primary underline">
                {t("adminHistory")}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card border border-border p-4 text-muted">{t("adminEmpty")}</p>
      )}
    </>
  );
}
