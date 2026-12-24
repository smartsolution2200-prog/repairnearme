import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { requireArea } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { changeJobStatus, reassignJob } from "@/lib/jobs/actions";
import { JOB_SELECT, toJob } from "@/lib/jobs/load";
import { isLate, isOpen, latestQuote, readLateRules } from "@/lib/jobs/status";
import { getSiteSettings } from "@/lib/site-settings";
import { FormMessage } from "@/components/auth/FormParts";
import LiveRefresh from "@/components/live/LiveRefresh";
import { JobDetails, QuoteList, StatusBadge } from "@/components/jobs/JobParts";

const FILTERS = ["attention", "late", "open", "closed"] as const;
type Filter = (typeof FILTERS)[number];
const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/jobs">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return { title: t("adminTitle"), robots: { index: false } };
}

export default async function AdminJobsPage({ params, searchParams }: PageProps<"/[locale]/admin/jobs">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <AdminJobs locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AdminJobs({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: non-admins get a 404. The database checks again.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const sp = await searchParams;
  const filter: Filter = FILTERS.includes(sp.show as Filter) ? (sp.show as Filter) : "attention";

  const supabase = await createClient();
  const [jobsRes, partnersRes] = await Promise.all([
    supabase.from("repair_jobs").select(`${JOB_SELECT}, partner:partners(display_name)`).order("created_at", { ascending: false }).limit(200),
    supabase.from("partners").select("id, display_name").eq("status", "approved").order("display_name"),
  ]);
  const error = jobsRes.error || partnersRes.error;
  if (error) console.error("admin jobs load failed", jobsRes.error?.code, partnersRes.error?.code);
  const rows = (jobsRes.data ?? []) as Record<string, unknown>[];
  const all = rows.map((r) => {
    const p = (Array.isArray(r.partner) ? r.partner[0] : r.partner) as { display_name?: string } | null;
    return { job: toJob(r, locale), shop: p?.display_name ?? "" };
  });
  const attention = (s: string) => s === "requested" || s === "rejected";
  const lateRules = readLateRules(await getSiteSettings());
  const now = new Date().getTime();
  const late = (job: (typeof all)[number]["job"]) => isLate(job.status, job.statusChangedAt, lateRules, now, latestQuote(job.quotes)?.status === "pending");
  const match = (f: Filter, job: (typeof all)[number]["job"]) =>
    f === "attention" ? attention(job.status) : f === "late" ? late(job) : f === "open" ? isOpen(job.status) : !isOpen(job.status);
  const shown = all.filter(({ job }) => match(filter, job));
  const shops = (partnersRes.data ?? []) as { id: string; display_name: string }[];

  return (
    <>
      <p>
        <Link href="/admin" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      </p>
      <h1 className="page-title">{t("adminTitle")}</h1>
      <LiveRefresh label={t("liveUpdated")} sources={[{ table: "repair_jobs" }]} />
      {sp.done ? <FormMessage tone="success">{t(sp.done === "reassigned" ? "reassignedNotice" : "adminDone")}</FormMessage> : null}
      {sp.error || error ? <FormMessage tone="error">{t("actionError")}</FormMessage> : null}

      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const n = all.filter(({ job }) => match(f, job)).length;
            return (
              <li key={f}>
                <Link
                  href={{ pathname: "/admin/jobs", query: { show: f } }}
                  aria-current={f === filter ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                    f === filter ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                  }`}
                >
                  {t(`adminFilters.${f}`)} ({n})
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {filter === "late" && lateRules.replyHours === null && lateRules.stepHours === null ? (
        <p className="alert-info">
          {t("lateNoRules")}{" "}
          <Link href="/admin/settings" className="link">{t("lateSetRules")}</Link>
        </p>
      ) : null}

      {shown.length === 0 ? (
        <p className="rounded-card border border-border p-6 text-muted">{t("adminEmpty")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {shown.map(({ job, shop }) => (
            <li key={job.id} className="flex flex-col gap-4 rounded-card border border-border p-5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold">{job.reference}</h2>
                <StatusBadge status={job.status} label={t(`status.${job.status}`)} />
                {late(job) ? <span className="badge border-danger/30 bg-danger-soft text-danger">{t("lateBadge")}</span> : null}
                <span className="text-muted">{shop}</span>
                <Link href={{ pathname: "/booking", query: { id: job.id } }} className="text-sm font-semibold text-primary underline"
                  aria-label={t("openBookingFor", { ref: job.reference })}>
                  {t("openBooking")}
                </Link>
              </div>
              {job.status === "rejected" && job.partnerNote ? <p className="text-sm">{t("reason", { note: job.partnerNote })}</p> : null}
              <JobDetails job={job} locale={locale} showContact />
              <QuoteList job={job} locale={locale} />
              <div className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
                {attention(job.status) && !shops.some((s) => s.id !== job.partnerId) ? (
                  <p className="text-sm text-muted">{t("noOtherShop")}</p>
                ) : attention(job.status) ? (
                  <form action={reassignJob} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="jobId" value={job.id} />
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor={`shop-${job.id}`} className="text-sm font-semibold">{t("reassignTo")}</label>
                      <select id={`shop-${job.id}`} name="newPartnerId" className={INPUT} required>
                        {shops.filter((s) => s.id !== job.partnerId).map((s) => (
                          <option key={s.id} value={s.id}>{s.display_name}</option>
                        ))}
                      </select>
                    </div>
                    <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover">
                      {t("reassign")}
                    </button>
                  </form>
                ) : (
                  <span />
                )}
                {job.status !== "completed" && job.status !== "cancelled" ? (
                  <form action={changeJobStatus}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="jobId" value={job.id} />
                    <input type="hidden" name="status" value="cancelled" />
                    <input type="hidden" name="back" value="admin" />
                    <button type="submit" aria-label={t("cancelFor", { ref: job.reference })}
                      className="inline-flex min-h-11 items-center justify-center rounded-full border border-danger px-5 font-semibold text-danger hover:bg-danger-soft">
                      {t("adminCancel")}
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">{t("adminNote")}</p>
    </>
  );
}
