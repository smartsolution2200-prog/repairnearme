import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { ShopKioskCard } from "@/components/kiosk/KioskCards";
import { KIOSK_STEPS } from "@/lib/kiosk/codes";
import { loadJobKiosks } from "@/lib/kiosk/load";
import { changeJobStatus, sendQuote } from "@/lib/jobs/actions";
import { JOB_SELECT, toJob, type JobRow } from "@/lib/jobs/load";
import { JOB_STATUSES, type JobStatus, canSendQuote, isOpen, latestQuote, partnerNext, repairGate } from "@/lib/jobs/status";
import LiveRefresh from "@/components/live/LiveRefresh";
import { FormMessage } from "@/components/auth/FormParts";
import { JobDetails, QuoteList, StatusBadge } from "@/components/jobs/JobParts";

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
  const kiosks = await loadJobKiosks(shown.map((j) => j.id));
  const now = new Date().getTime();
  const openCount = jobs.filter((j) => isOpen(j.status)).length;
  const newCount = jobs.filter((j) => j.status === "requested").length;

  return (
    <>
      <p>
        <Link href="/partner" className="text-sm font-semibold text-primary underline">{t("backToPartner")}</Link>
      </p>
      <header className="flex flex-col gap-2">
        <h1 className="page-title">{t("partnerTitle")}</h1>
        <p className="text-muted">{membership.displayName}</p>
        <LiveRefresh label={t("liveUpdated")} sources={[{ table: "repair_jobs", filter: `partner_id=eq.${partnerId}` }]} />
        {newCount ? <p className="font-semibold">{t("newCount", { count: newCount })}</p> : null}
      </header>
      {sp.done === "quote" ? (
        <FormMessage tone="success">{t("quoteSentNotice")}</FormMessage>
      ) : typeof sp.done === "string" && (JOB_STATUSES as readonly string[]).includes(sp.done) ? (
        <FormMessage tone="success">{t("updatedTo", { status: t(`status.${sp.done as JobStatus}`) })}</FormMessage>
      ) : null}
      {sp.error === "price" ? <FormMessage tone="error">{t("quotePriceError")}</FormMessage> : null}
      {(sp.error && sp.error !== "price") || error ? <FormMessage tone="error">{t("actionError")}</FormMessage> : null}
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
                <Link href={{ pathname: "/booking", query: { id: j.id } }} className="text-sm font-semibold text-primary underline"
                  aria-label={t("openBookingFor", { ref: j.reference })}>
                  {t("openBooking")}
                </Link>
              </div>
              <JobDetails job={j} locale={locale} showContact />
              {j.quotes.length ? (
                <section aria-label={t("quoteHeading")} className="flex flex-col gap-1">
                  <h3 className="font-semibold">{t("quoteHeading")}</h3>
                  <QuoteList job={j} locale={locale} />
                </section>
              ) : null}
              {kiosks.has(j.id) ? (
                <ShopKioskCard k={kiosks.get(j.id)!} status={j.status} declined={latestQuote(j.quotes)?.status === "declined"} now={now} locale={locale} />
              ) : null}
              <JobActions job={j} locale={locale} partnerId={partnerId} canDecide={canDecide} atKiosk={kiosks.has(j.id)} t={t} />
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
  atKiosk,
  t,
}: {
  job: JobRow;
  locale: string;
  partnerId: string;
  canDecide: boolean;
  atKiosk: boolean;
  t: Awaited<ReturnType<typeof getTranslations<"Jobs">>>;
}) {
  const latest = latestQuote(job.quotes);
  const next = partnerNext(job.status, job.serviceType, job.quotedPriceOre, latest?.status ?? null).filter((s) => !atKiosk || !KIOSK_STEPS.includes(s));
  if (canSendQuote(job.status)) {
    const gate = repairGate(job.quotedPriceOre, latest?.status ?? null);
    return (
      <div className="flex flex-col gap-4 border-t border-border pt-4">
        {gate !== "ok" ? <p className="text-sm font-semibold">{t(`gate.${gate}`)}</p> : null}
        <StepButtons job={job} locale={locale} partnerId={partnerId} next={next} t={t} />
        <form action={sendQuote} className="flex flex-col gap-3 rounded-card border border-border p-4">
          <Hidden job={job} locale={locale} partnerId={partnerId} />
          <h3 className="font-semibold">{latest ? t("sendNewQuoteHeading") : t("sendQuoteHeading")}</h3>
          <p className="text-sm text-muted">{t("sendQuoteHelp")}</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`price-${job.id}`} className="text-sm font-semibold">{t("quotePrice")}</label>
            <input id={`price-${job.id}`} name="price" inputMode="decimal" required maxLength={12}
              className="min-h-11 w-40 rounded-lg border border-muted bg-background px-3 text-base text-foreground" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`quote-note-${job.id}`} className="text-sm font-semibold">{t("quoteNote")}</label>
            <textarea id={`quote-note-${job.id}`} name="note" rows={2} maxLength={1000}
              className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground" />
          </div>
          <div>
            <button type="submit" className={PRIMARY} aria-label={t("sendQuoteFor", { ref: job.reference })}>{t("sendQuote")}</button>
          </div>
        </form>
      </div>
    );
  }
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
    <div className="border-t border-border pt-4">
      <StepButtons job={job} locale={locale} partnerId={partnerId} next={next} t={t} />
    </div>
  );
}

function StepButtons({
  job,
  locale,
  partnerId,
  next,
  t,
}: {
  job: JobRow;
  locale: string;
  partnerId: string;
  next: JobStatus[];
  t: Awaited<ReturnType<typeof getTranslations<"Jobs">>>;
}) {
  if (!next.length) return null;
  const unrepaired = latestQuote(job.quotes)?.status === "declined";
  return (
    <div className="flex flex-wrap gap-3">
      {next.map((s) => (
        <form key={s} action={changeJobStatus}>
          <Hidden job={job} locale={locale} partnerId={partnerId} />
          <input type="hidden" name="status" value={s} />
          <button type="submit" className={PRIMARY}>{unrepaired ? t("returnUnrepaired") : t(`action.${s}`)}</button>
        </form>
      ))}
    </div>
  );
}
