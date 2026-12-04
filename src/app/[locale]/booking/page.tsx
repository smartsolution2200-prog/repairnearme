import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { getPartnerProfile } from "@/lib/catalogue";
import { answerQuote, changeJobStatus, postJobMessage } from "@/lib/jobs/actions";
import { dateTimeFormat } from "@/lib/jobs/load";
import { loadJob } from "@/lib/jobs/load";
import { canCustomerCancel, canSendQuote, latestQuote } from "@/lib/jobs/status";
import { formatKr } from "@/lib/partners/services";
import { FormMessage } from "@/components/auth/FormParts";
import { JobDetails, QuoteList, StatusBadge, Tracker } from "@/components/jobs/JobParts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CARD = "flex flex-col gap-4 rounded-card border border-border bg-card p-5";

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
  const { job, history, messages } = loaded;
  const isCustomer = job.customerId === result.user.id;
  const isMember = result.access.partners.some((p) => p.partnerId === job.partnerId);
  const viewerBack = isCustomer ? back : (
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
  const me = isCustomer ? "customer" : isMember ? "partner" : "admin";
  const shop = await getPartnerProfile(job.partnerId);
  const shopName = shop && shop !== "missing" ? shop.name : null;
  const latest = latestQuote(job.quotes);
  const open = latest?.status === "pending" && canSendQuote(job.status) ? latest : null;

  return (
    <>
      {viewerBack}
      {sp.booked === "1" ? <FormMessage tone="success">{t("bookedNotice")}</FormMessage> : null}
      {sp.done === "cancelled" ? <FormMessage tone="success">{t("cancelledNotice")}</FormMessage> : null}
      {sp.done === "quoteApproved" ? <FormMessage tone="success">{t("quoteApprovedNotice")}</FormMessage> : null}
      {sp.done === "quoteDeclined" ? <FormMessage tone="success">{t("quoteDeclinedNotice")}</FormMessage> : null}
      {sp.done === "message" ? <FormMessage tone="success">{t("messageSent")}</FormMessage> : null}
      {sp.error === "message" ? <FormMessage tone="error">{t("messageEmpty")}</FormMessage> : null}
      {sp.error && sp.error !== "message" ? <FormMessage tone="error">{t("actionError")}</FormMessage> : null}
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-muted">{t("referenceLabel")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{job.reference}</h1>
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

      <section aria-labelledby="tracker-heading" className={CARD}>
        <h2 id="tracker-heading" className="text-lg font-semibold">{t("trackerHeading")}</h2>
        <Tracker job={job} history={history} locale={locale} />
      </section>

      <section aria-labelledby="details-heading" className={CARD}>
        <h2 id="details-heading" className="text-lg font-semibold">{t("detailsHeading")}</h2>
        <JobDetails job={job} locale={locale} showContact />
      </section>

      {job.quotes.length ? (
        <section aria-labelledby="quotes-heading" className={CARD}>
          <h2 id="quotes-heading" className="text-lg font-semibold">{t("quoteHeading")}</h2>
          <QuoteList job={job} locale={locale} />
        </section>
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
        {canWrite ? (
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

      <p className="rounded-card border border-border p-4 text-sm">{t("paymentNote")}</p>
      <p className="text-sm text-muted">{t("notificationsNote")}</p>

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
