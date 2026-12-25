import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { getPartnerProfile } from "@/lib/catalogue";
import { answerQuote, changeJobStatus, postJobMessage, setReviewHidden, submitReview } from "@/lib/jobs/actions";
import JobMedia from "@/components/jobs/JobMedia";
import JobOnlinePayment from "@/components/jobs/JobOnlinePayment";
import { loadOnlinePayment } from "@/lib/payments/load";
import Stars from "@/components/reviews/Stars";
import { CustomerKioskCard, ShopKioskCard } from "@/components/kiosk/KioskCards";
import { loadJobKiosks } from "@/lib/kiosk/load";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat } from "@/lib/jobs/load";
import { loadJob } from "@/lib/jobs/load";
import { canCustomerCancel, canSendQuote, isLate, latestQuote, readLateRules } from "@/lib/jobs/status";
import { getSiteSettings } from "@/lib/site-settings";
import { formatKr } from "@/lib/partners/services";
import LiveRefresh from "@/components/live/LiveRefresh";
import PrintButton from "@/components/jobs/PrintButton";
import { FormMessage } from "@/components/auth/FormParts";
import { JobDetails, QuoteList, RepairRecord, StatusBadge, Tracker } from "@/components/jobs/JobParts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CARD = "flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";

export async function generateMetadata({ params }: PageProps<"/[locale]/booking">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return { title: t("bookingTitle"), robots: { index: false } };
}

export default async function BookingPage({ params, searchParams }: PageProps<"/[locale]/booking">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Booking locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Booking({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id.toLowerCase() : "";
  if (!UUID.test(id)) notFound();
  const result = await getUserAccess();
  if (!result) {
    return redirect({ href: { pathname: "/login", query: { next: `/${locale}/booking?id=${id}` } }, locale });
  }
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const loaded = await loadJob(id, locale);
  const back = (
    <p>
      <Link href="/bookings" className="text-sm font-semibold text-primary underline">{t("backToBookings")}</Link>
    </p>
  );
  if ("error" in loaded) {
    return (
      <>
        {back}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">{t("loadError")}</p>
      </>
    );
  }
  // RLS returns nothing for jobs that are not the user's.
  if (!loaded.job) notFound();
  const { job, history, messages, review } = loaded;
  const isCustomer = job.customerId === result.user.id;
  const isMember = result.access.partners.some((p) => p.partnerId === job.partnerId);
  const isAdmin = result.access.platformRoles.includes("admin");
  // An owner or administrator of the company the repair was booked for: read only.
  const isCompany = !isCustomer && !isMember && !isAdmin;
  const viewerBack = isCustomer ? back : isCompany ? (
    <p>
      <Link href="/company" className="text-sm font-semibold text-primary underline">{t("backToCompany")}</Link>
    </p>
  ) : (
    <p>
      {isMember ? (
        <Link href={{ pathname: "/partner/jobs", query: { id: job.partnerId } }} className="text-sm font-semibold text-primary underline">{t("backToPartnerJobs")}</Link>
      ) : (
        <Link href="/admin/jobs" className="text-sm font-semibold text-primary underline">{t("backToAdmin")}</Link>
      )}
    </p>
  );
  const date = dateTimeFormat(locale);
  const canWrite = job.status !== "rejected" && job.status !== "cancelled";
  const me = isCustomer ? "customer" : isMember ? "partner" : isAdmin ? "admin" : "company";
  const shop = await getPartnerProfile(job.partnerId);
  const shopName = shop && shop !== "missing" ? shop.name : null;
  const latest = latestQuote(job.quotes);
  const open = latest?.status === "pending" && canSendQuote(job.status) ? latest : null;
  const online = await loadOnlinePayment(job.id, job.partnerId, isCustomer);
  const kiosk = (await loadJobKiosks([job.id])).get(job.id);
  const technician = job.technicianId ? await (await createClient()).rpc("job_private_technician", { p_job_id: job.id }) : null;
  if (technician?.error) console.error("job technician load failed", technician.error.code);
  const technicianName = (technician?.data as string | null | undefined) ?? null;
  const paid = kiosk ? Boolean((await (await createClient()).from("repair_jobs").select("paid_at").eq("id", job.id).maybeSingle()).data?.paid_at) : false;

  return (
    <>
      {viewerBack}
      <LiveRefresh label={t("liveUpdated")} sources={[
        { table: "repair_jobs", filter: `id=eq.${job.id}` },
        { table: "repair_job_messages", filter: `job_id=eq.${job.id}` },
        { table: "repair_job_quotes", filter: `job_id=eq.${job.id}` },
        { table: "repair_job_payments", filter: `job_id=eq.${job.id}` },
      ]} />
      {sp.booked === "1" ? <FormMessage tone="success">{t("bookedNotice")}</FormMessage> : null}
      {sp.company === "failed" ? <FormMessage tone="error">{t("companyLinkFailed")}</FormMessage> : null}
      {sp.kiosk === "failed" ? <FormMessage tone="error">{t("kioskFailed")}</FormMessage> : null}
      {sp.done === "cancelled" ? <FormMessage tone="success">{t("cancelledNotice")}</FormMessage> : null}
      {sp.done === "quoteApproved" ? <FormMessage tone="success">{t("quoteApprovedNotice")}</FormMessage> : null}
      {sp.done === "quoteDeclined" ? <FormMessage tone="success">{t("quoteDeclinedNotice")}</FormMessage> : null}
      {sp.done === "review" ? <FormMessage tone="success">{t("reviewThanks")}</FormMessage> : null}
      {sp.done === "reviewHidden" ? <FormMessage tone="success">{t("reviewHiddenNotice")}</FormMessage> : null}
      {sp.done === "reviewShown" ? <FormMessage tone="success">{t("reviewShownNotice")}</FormMessage> : null}
      {sp.error === "rating" ? <FormMessage tone="error">{t("ratingRequired")}</FormMessage> : null}
      {sp.done === "message" ? <FormMessage tone="success">{t("messageSent")}</FormMessage> : null}
      {sp.error === "message" ? <FormMessage tone="error">{t("messageEmpty")}</FormMessage> : null}
      {sp.error && sp.error !== "message" && sp.error !== "rating" ? <FormMessage tone="error">{t("actionError")}</FormMessage> : null}
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-muted">{t("referenceLabel")}</p>
        <h1 className="page-title">{job.reference}</h1>
        <p>
          <StatusBadge status={job.status} label={t(`status.${job.status}`)} />
        </p>
        <p className="text-muted">
          {shopName ? (
            <Link href={{ pathname: "/repair-shop", query: { id: job.partnerId } }} className="text-primary underline">
              {shopName}
            </Link>
          ) : (
            t("shopUnavailable")
          )}
        </p>
      </header>

      {open ? (
        <section aria-labelledby="quote-heading" className="flex flex-col gap-4 rounded-card border-2 border-primary bg-card p-5">
          <h2 id="quote-heading" className="text-lg font-semibold">{t("quoteWaitingHeading")}</h2>
          <p className="text-3xl font-bold">{formatKr(open.amountOre, locale)}</p>
          {open.note ? <p className="whitespace-pre-line break-words">{open.note}</p> : null}
          {isCustomer ? (
            <>
              <p className="text-sm text-muted">{t("quoteAnswerHelp")}</p>
              <div className="flex flex-wrap gap-3">
                {(["approve", "decline"] as const).map((a) => (
                  <form key={a} action={answerQuote}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="jobId" value={job.id} />
                    <input type="hidden" name="quoteId" value={open.id} />
                    <input type="hidden" name="answer" value={a} />
                    <button
                      type="submit"
                      className={
                        a === "approve"
                          ? "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
                          : "inline-flex min-h-11 items-center justify-center rounded-full border border-danger px-6 font-semibold text-danger hover:bg-danger-soft"
                      }
                    >
                      {t(a === "approve" ? "quoteApprove" : "quoteDecline")}
                    </button>
                  </form>
                ))}
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {kiosk && isMember && !isCustomer ? (
        <ShopKioskCard k={kiosk} status={job.status} declined={latest?.status === "declined"} now={new Date().getTime()} locale={locale} />
      ) : kiosk ? (
        <CustomerKioskCard k={kiosk} status={job.status} paid={paid} owner={isCustomer} locale={locale} />
      ) : null}

      <section aria-labelledby="tracker-heading" className={CARD}>
        <h2 id="tracker-heading" className="text-lg font-semibold">{t("trackerHeading")}</h2>
        <Tracker job={job} history={history} locale={locale} kiosk={!!kiosk} shopName={shopName}
          late={isLate(job.status, job.statusChangedAt, readLateRules(await getSiteSettings()), new Date().getTime(), latest?.status === "pending")} />
        {technicianName ? <p className="text-sm">{t("privateTechnician", { name: technicianName })}</p> : null}
      </section>

      <JobOnlinePayment data={online} jobId={job.id} jobStatus={job.status} locale={locale} isCustomer={isCustomer}
        canManage={isMember || isAdmin} notice={typeof sp.pay === "string" ? sp.pay : undefined} />

      <JobMedia jobId={job.id} locale={locale} canAdd={isMember || isAdmin} online={online.enabled} notice={typeof sp.media === "string" ? sp.media : undefined} />

      <section aria-labelledby="details-heading" className={CARD}>
        <h2 id="details-heading" className="text-lg font-semibold">{t("detailsHeading")}</h2>
        <JobDetails job={job} locale={locale} showContact />
      </section>

      <RepairRecord job={job} history={history} shopName={shopName} locale={locale} />

      {job.quotes.length ? (
        <section aria-labelledby="quotes-heading" className={CARD}>
          <h2 id="quotes-heading" className="text-lg font-semibold">{t("quoteHeading")}</h2>
          <QuoteList job={job} locale={locale} />
        </section>
      ) : null}

      {review ? (
        <section aria-labelledby="review-heading" className={CARD}>
          <h2 id="review-heading" className="text-lg font-semibold">{t("reviewHeading")}</h2>
          <p className="flex items-center gap-2">
            <Stars value={review.rating} />
            <span>{t("starsOutOf", { count: review.rating })}</span>
          </p>
          {review.comment ? <p className="whitespace-pre-line break-words">{review.comment}</p> : null}
          {review.hidden ? <p className="text-sm font-semibold text-danger">{t("reviewIsHidden")}</p> : null}
          {isAdmin && !isCustomer && !isMember ? (
            <form action={setReviewHidden}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="jobId" value={job.id} />
              <input type="hidden" name="reviewId" value={review.id} />
              <input type="hidden" name="hidden" value={review.hidden ? "0" : "1"} />
              <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-border px-5 font-semibold hover:bg-background">
                {review.hidden ? t("reviewShow") : t("reviewHide")}
              </button>
            </form>
          ) : null}
        </section>
      ) : isCustomer && job.status === "completed" ? (
        <form action={submitReview} className={CARD}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="jobId" value={job.id} />
          <h2 className="text-lg font-semibold">{t("reviewAsk")}</h2>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold">{t("ratingLegend")}</legend>
            <div className="flex flex-wrap gap-2">
              {[5, 4, 3, 2, 1].map((n) => (
                <label key={n} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-4">
                  <input type="radio" name="rating" value={n} required className="h-5 w-5 accent-[var(--primary)]" />
                  <span aria-hidden="true" className="text-star">{"★".repeat(n)}</span>
                  <span className="sr-only">{t("starsOutOf", { count: n })}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="review-comment" className="text-sm font-semibold">{t("reviewComment")}</label>
            <textarea id="review-comment" name="comment" rows={3} maxLength={1000} aria-describedby="review-hint"
              className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground" />
            <p id="review-hint" className="text-sm text-muted">{t("reviewHint")}</p>
          </div>
          <div>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover">
              {t("reviewSend")}
            </button>
          </div>
        </form>
      ) : null}

      <section id="messages" aria-labelledby="messages-heading" className={CARD}>
        <h2 id="messages-heading" className="text-lg font-semibold">{t("messagesHeading")}</h2>
        {messages.length ? (
          <ol className="flex flex-col gap-3">
            {messages.map((m) => (
              <li
                key={m.id}
                className={`flex flex-col gap-1 rounded-lg border p-3 ${m.sender_kind === me ? "border-primary bg-background sm:ml-8" : "border-border sm:mr-8"}`}
              >
                <p className="text-sm font-semibold">
                  {m.sender_kind === me ? t("messageFromYou") : t(`messageFrom.${m.sender_kind}`, { shop: shopName ?? "" })}
                  <span className="font-normal text-muted"> · {date.format(new Date(m.created_at))}</span>
                </p>
                <p className="whitespace-pre-line break-words">{m.body}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-muted">{t("noMessages")}</p>
        )}
        {isCompany ? (
          <p className="text-sm text-muted">{t("companyReadOnly")}</p>
        ) : canWrite ? (
          <form action={postJobMessage} className="flex flex-col gap-2">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="jobId" value={job.id} />
            <label htmlFor="message-body" className="text-sm font-semibold">{t("messageLabel")}</label>
            <textarea id="message-body" name="body" rows={3} maxLength={2000} required aria-describedby="message-hint"
              className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground" />
            <p id="message-hint" className="text-sm text-muted">{t("messageHint")}</p>
            <div>
              <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover">
                {t("messageSend")}
              </button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-muted">{t("messagesClosed")}</p>
        )}
      </section>

      <p className="rounded-card border border-border p-4 text-sm">{t(online.enabled ? "paymentNoteOnline" : "paymentNote")}</p>
      <p className="text-sm text-muted">{t("notificationsNote")}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center print:hidden">
        <PrintButton label={t("printSummary")} />
        {isCustomer && (job.status === "completed" || job.status === "cancelled") ? (
          <Link href={{ pathname: "/book", query: { partner: job.partnerId, again: job.id } }}
            className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover">
            {t("bookAgain")}
          </Link>
        ) : null}
        {isCustomer || isMember ? (
          <Link href={{ pathname: "/support", query: { job: job.id } }} className="font-semibold text-primary underline">
            {t("reportProblem")}
          </Link>
        ) : null}
      </div>

      {isCustomer && canCustomerCancel(job.status) ? (
        <form action={changeJobStatus} className={CARD}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="jobId" value={job.id} />
          <input type="hidden" name="status" value="cancelled" />
          <h2 className="text-lg font-semibold">{t("cancelHeading")}</h2>
          <p className="text-sm text-muted">{t("cancelHelp")}</p>
          <div>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-danger px-5 font-semibold text-danger hover:bg-danger-soft">
              {t("cancel")}
            </button>
          </div>
        </form>
      ) : null}
    </>
  );
}
