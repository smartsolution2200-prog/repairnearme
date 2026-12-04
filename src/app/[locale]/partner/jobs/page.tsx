import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { changeJobStatus } from "@/lib/jobs/actions";
import { JOB_SELECT, toJob, type JobRow } from "@/lib/jobs/load";
import { isOpen, nextStatuses } from "@/lib/jobs/status";
import { FormMessage } from "@/components/auth/FormParts";
import { JobDetails, StatusBadge } from "@/components/jobs/JobParts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PRIMARY =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const SECONDARY =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-danger px-5 font-semibold text-danger hover:bg-danger-soft";

export async function generateMetadata({ params }: PageProps<"/[locale]/partner/jobs">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return { title: t("partnerTitle"), robots: { index: false } };
}

export default async function PartnerJobsPage({ params, searchParams }: PageProps<"/[locale]/partner/jobs">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <PartnerJobs locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PartnerJobs({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const partnerId = typeof sp.id === "string" ? sp.id : "";
  const show = sp.show === "closed" ? "closed" : "open";
  const result = await getUserAccess();
  if (!result) {
    return redirect({ href: { pathname: "/login", query: { next: `/${locale}/partner/jobs?id=${partnerId}` } }, locale });
  }
  const membership = UUID.test(partnerId) ? result.access.partners.find((p) => p.partnerId === partnerId) : undefined;
  if (!membership) notFound();
  const canDecide = membership.role === "owner" || membership.role === "manager";
  const t = await getTranslations({ locale, namespace: "Jobs" });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("repair_jobs")
    .select(JOB_SELECT)
    .eq("partner_id", partnerId)
    .order("created_at", { ascending: false })
    .limit(200);
  const jobs = (data ?? []).map((r) => toJob(r as Record<string, unknown>, locale));
  const shown = jobs.filter((j) => (show === "open" ? isOpen(j.status) : !isOpen(j.status)));
  const openCount = jobs.filter((j) => isOpen(j.status)).length;
  const newCount = jobs.filter((j) => j.status === "requested").length;

  return (
    <>
      <p>
        <Link href="/partner" className="text-sm font-semibold text-primary underline">{t("backToPartner")}</Link>
      </p>
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">{t("partnerTitle")}</h1>
        <p className="text-muted">{membership.displayName}</p>
        {newCount ? <p className="font-semibold">{t("newCount", { count: newCount })}</p> : null}
      </header>
      {sp.done ? <FormMessage tone="success">{t("updatedTo", { status: t(`status.${String(sp.done)}`) })}</FormMessage> : null}
      {sp.error || error ? <FormMessage tone="error">{t("actionError")}</FormMessage> : null}
      <p className="text-sm text-muted">{t("partnerNotificationsNote")}</p>

      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {(["open", "closed"] as const).map((s) => (
            <li key={s}>
              <Link
                href={{ pathname: "/partner/jobs", query: { id: partnerId, show: s } }}
                aria-current={s === show ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                  s === show ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-card"
                }`}
              >
                {s === "open" ? t("openJobs", { count: openCount }) : t("closedJobs", { count: jobs.length - openCount })}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {shown.length === 0 ? (
        <p className="rounded-card border border-border p-6 text-muted">{show === "open" ? t("noOpenJobs") : t("noClosedJobs")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {shown.map((j) => (
            <li key={j.id} className="flex flex-col gap-4 rounded-card border border-border p-5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold">{j.reference}</h2>
                <StatusBadge status={j.status} label={t(`status.${j.status}`)} />
              </div>
              <JobDetails job={j} locale={locale} showContact />
              <JobActions job={j} locale={locale} partnerId={partnerId} canDecide={canDecide} t={t} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Hidden({ job, locale, partnerId }: { job: JobRow; locale: string; partnerId: string }) {
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="jobId" value={job.id} />
      <input type="hidden" name="partnerId" value={partnerId} />
      <input type="hidden" name="back" value="partner" />
    </>
  );
}

function JobActions({
  job,
  locale,
  partnerId,
  canDecide,
  t,
}: {
  job: JobRow;
  locale: string;
  partnerId: string;
  canDecide: boolean;
  t: Awaited<ReturnType<typeof getTranslations<"Jobs">>>;
}) {
  const next = nextStatuses(job.status, job.serviceType);
  if (!next.length) return null;
  if (job.status === "requested") {
    if (!canDecide) return <p className="text-sm text-muted">{t("onlyOwnerDecides")}</p>;
    return (
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <form action={changeJobStatus}>
          <Hidden job={job} locale={locale} partnerId={partnerId} />
          <input type="hidden" name="status" value="accepted" />
          <button type="submit" className={PRIMARY} aria-label={t("acceptFor", { ref: job.reference })}>{t("accept")}</button>
        </form>
        <form action={changeJobStatus} className="flex flex-col gap-2">
          <Hidden job={job} locale={locale} partnerId={partnerId} />
          <input type="hidden" name="status" value="rejected" />
          <label htmlFor={`reason-${job.id}`} className="text-sm font-semibold">{t("rejectReason")}</label>
          <input id={`reason-${job.id}`} name="note" maxLength={1000}
            className="min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground" />
          <div>
            <button type="submit" className={SECONDARY} aria-label={t("rejectFor", { ref: job.reference })}>{t("reject")}</button>
          </div>
        </form>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-3 border-t border-border pt-4">
      {next.map((s) => (
        <form key={s} action={changeJobStatus}>
          <Hidden job={job} locale={locale} partnerId={partnerId} />
          <input type="hidden" name="status" value={s} />
          <button type="submit" className={PRIMARY}>{t(`action.${s}`)}</button>
        </form>
      ))}
    </div>
  );
}
