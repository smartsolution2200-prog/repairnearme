import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat } from "@/lib/jobs/load";
import { CASE_BADGE, CASE_SELECT, type CaseRow, caseNumber, one } from "@/lib/support/cases";
import LiveRefresh from "@/components/live/LiveRefresh";
import { FormMessage } from "@/components/auth/FormParts";

const FILTERS = ["waiting", "resolved", "all"] as const;
type Filter = (typeof FILTERS)[number];
const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/support">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Support" });
  return { title: t("adminTitle"), robots: { index: false } };
}

export default async function AdminSupportPage({ params, searchParams }: PageProps<"/[locale]/admin/support">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Support" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminSupport locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminSupport({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: non-admins get a 404. The database (RLS) checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "Support" });
  const sp = await searchParams;
  const filter: Filter = FILTERS.includes(sp.show as Filter) ? (sp.show as Filter) : "waiting";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";

  const supabase = await createClient();
  const { data, error } = await supabase.from("support_tickets").select(CASE_SELECT).order("updated_at", { ascending: false }).limit(500);
  if (error) console.error("admin support load failed", error.code);
  const all = ((data ?? []) as CaseRow[]).map((c) => ({ ...c, ref: one(c.job)?.reference ?? "", shop: one(c.partner)?.display_name ?? "" }));
  const matches = (f: Filter, c: (typeof all)[number]) => (f === "all" ? true : f === "resolved" ? c.status === "resolved" : c.status !== "resolved");
  const needle = q.toLocaleLowerCase(locale);
  const shown = all.filter(
    (c) => matches(filter, c) && (!needle || [caseNumber(c.id), c.ref, c.shop].some((v) => v.toLocaleLowerCase(locale).includes(needle))),
  );
  const date = dateTimeFormat(locale);

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdminHome")}</Link>
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{t("adminTitle")}</h1>
      <LiveRefresh label={t("liveUpdated")} sources={[{ table: "support_tickets" }]} />
      <p className="text-muted">{t("adminIntro")}</p>
      {error ? <FormMessage tone="error">{t("loadError")}</FormMessage> : null}

      <form role="search" action="" className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <input type="hidden" name="show" value={filter} />
        <div className="flex flex-1 flex-col gap-1.5">
          <label htmlFor="case-q" className="text-sm font-semibold">{t("searchLabel")}</label>
          <input id="case-q" name="q" type="search" defaultValue={q} className={INPUT} maxLength={100} />
        </div>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover">
          {t("search")}
        </button>
      </form>

      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={{ pathname: "/admin/support", query: q ? { show: f, q } : { show: f } }}
                aria-current={f === filter ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                  f === filter ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                }`}
              >
                {t(`filters.${f}`)} ({all.filter((c) => matches(f, c)).length})
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {shown.length === 0 ? (
        <p className="rounded-card border border-border p-6 text-muted">{t("adminEmpty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((c) => (
            <li key={c.id} className="flex flex-col gap-1 rounded-card border border-border p-4">
              <p className="flex flex-wrap items-center gap-3">
                <Link href={{ pathname: "/support", query: { id: String(c.id) } }} className="font-semibold text-primary underline">
                  {caseNumber(c.id)} · {t(`topics.${c.topic}`)}
                </Link>
                <span className={`inline-flex rounded-full border px-3 py-0.5 text-sm font-semibold ${CASE_BADGE[c.status]}`}>{t(`status.${c.status}`)}</span>
              </p>
              <p className="text-sm text-muted">
                {[t(`openedBy.${c.opener_kind}`), c.ref, c.shop, t("updated", { date: date.format(new Date(c.updated_at)) })].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">{t("notificationsNote")}</p>
    </>
  );
}
