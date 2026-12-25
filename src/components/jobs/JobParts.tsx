import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { formatKr } from "@/lib/partners/services";
import { dateTimeFormat, type JobRow } from "@/lib/jobs/load";
import { type JobStatus, canSendQuote, deviceHolder, latestQuote, trackerSteps } from "@/lib/jobs/status";
import { Link } from "@/i18n/navigation";
import { getPartnerProfile } from "@/lib/catalogue";
import { createClient } from "@/lib/supabase/server";
import { SITE } from "@/lib/site";

type History = { status: JobStatus; note: string | null; created_at: string }[];

export function StatusBadge({ status, label }: { status: JobStatus; label: string }) {
  const tone =
    status === "rejected" || status === "cancelled"
      ? "border-danger text-danger"
      : status === "completed"
        ? "border-success text-success"
        : "border-primary text-primary";
  return <span className={`inline-flex rounded-full border px-3 py-0.5 text-sm font-semibold ${tone}`}>{label}</span>;
}

/** The customer tracker: the steps for this service type, done steps with their time. */
export async function Tracker({ job, history, locale, kiosk = false, late = false, shopName = null }: {
  job: JobRow; history: History; locale: Locale;
  /** A kiosk card says what happens next instead. */ kiosk?: boolean;
  /** The current step is over the admin-set time limit. */ late?: boolean;
  shopName?: string | null;
}) {
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const date = dateTimeFormat(locale);
  const reached = new Map<JobStatus, string>();
  for (const h of history) reached.set(h.status, h.created_at);
  const ended = job.status === "rejected" || job.status === "cancelled";
  const steps = trackerSteps(job.serviceType);
  const currentIndex = steps.indexOf(job.status);
  const holder = deviceHolder(job.status, job.serviceType);
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => {
        // A step skipped on the way (a device handed back without repair) stays open.
        const done = !ended && currentIndex >= i && (reached.has(s) || currentIndex === i);
        const skipped = !ended && currentIndex > i && !done;
        const current = !ended && currentIndex === i;
        const at = reached.get(s);
        return (
          <li key={s} className="flex gap-3" aria-current={current ? "step" : undefined}>
            <div className="flex flex-col items-center">
              <span
                aria-hidden="true"
                className={`mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${done ? "border-primary bg-primary" : "border-muted bg-background"}`}
              />
              {i < steps.length - 1 ? <span aria-hidden="true" className={`w-0.5 flex-1 ${done && currentIndex > i ? "bg-primary" : "bg-border"}`} /> : null}
            </div>
            <div className="pb-4">
              <p className={done ? "font-semibold" : "text-muted"}>
                {t(`tracker.${s}`)}
                {skipped ? <span> ({t("stepSkipped")})</span> : <span className="sr-only"> {done ? t("stepDone") : t("stepNotYet")}</span>}
              </p>
              {done && at ? <p className="text-sm text-muted">{date.format(new Date(at))}</p> : null}
              {current && s !== "completed" && !(kiosk && s !== "in_repair") ? <p className="text-sm">{nextText(job, s, t)}</p> : null}
              {current && !kiosk && holder && job.serviceType !== "home_visit" ? (
                <p className="text-sm"><span className="font-semibold">{t("holderLabel")}</span> {t(`holder.${holder}`, { shop: shopName ?? t("holderShopFallback") })}</p>
              ) : null}
              {current && late ? <p className="alert-warning mt-1 p-2">{t("lateCustomer")}</p> : null}
            </div>
          </li>
        );
      })}
      {ended ? (
        <li className="flex gap-3">
          <span aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 rounded-full border-2 border-danger bg-danger" />
          <div>
            <p className="font-semibold text-danger">{t(`tracker.${job.status}`)}</p>
            <p className="text-sm text-muted">{date.format(new Date(job.statusChangedAt))}</p>
            {job.status === "rejected" && job.partnerNote ? <p className="text-sm">{t("reason", { note: job.partnerNote })}</p> : null}
            <p className="text-sm">{t(job.status === "rejected" ? "rejectedHelp" : "cancelledHelp")}</p>
          </div>
        </li>
      ) : null}
    </ol>
  );
}

function nextText(job: JobRow, s: JobStatus, t: Awaited<ReturnType<typeof getTranslations<"Jobs">>>) {
  const q = canSendQuote(s) ? latestQuote(job.quotes) : null;
  if (q?.status === "pending") return t("nextQuotePending");
  if (q?.status === "declined") return t("nextQuoteDeclined");
  return t(`next.${s}.${job.serviceType}`);
}

/** The prices a shop sent for a job, newest first. */
export async function QuoteList({ job, locale }: { job: JobRow; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const date = dateTimeFormat(locale);
  if (!job.quotes.length) return null;
  return (
    <ul className="flex flex-col divide-y divide-border">
      {job.quotes.map((q) => (
        <li key={q.id} className="flex flex-col gap-1 py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className={q.status === "withdrawn" ? "text-muted line-through" : "text-lg font-semibold"}>
              {formatKr(q.amountOre, locale)}
            </span>
            <span className={`text-sm font-semibold ${q.status === "declined" ? "text-danger" : q.status === "approved" ? "text-success" : "text-muted"}`}>
              {t(`quoteStatus.${q.status}`)}
            </span>
          </p>
          {q.note ? <p className="whitespace-pre-line break-words text-sm">{q.note}</p> : null}
          <p className="text-sm text-muted">
            {t("quoteSentAt", { date: date.format(new Date(q.createdAt)) })}
            {q.decidedAt ? ` · ${t("quoteAnsweredAt", { date: date.format(new Date(q.decidedAt)) })}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Device, problem, service and contact details of a job. */
export async function JobDetails({
  job,
  locale,
  showContact,
}: {
  job: JobRow;
  locale: Locale;
  showContact: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const date = dateTimeFormat(locale);
  const device = [job.brand, job.deviceModel].filter(Boolean).join(" ");
  const address = [job.street, [job.postcode, job.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[11rem_1fr]">
      <dt className="text-muted">{t("repair")}</dt>
      <dd>{job.category}</dd>
      {device ? (
        <>
          <dt className="text-muted">{t("device")}</dt>
          <dd className="break-words">{device}</dd>
        </>
      ) : null}
      <dt className="text-muted">{t("problem")}</dt>
      <dd className="whitespace-pre-line break-words">{job.problem}</dd>
      <dt className="text-muted">{t("service")}</dt>
      <dd>{t(`serviceTypes.${job.serviceType}`)}</dd>
      <dt className="text-muted">{t("preferredTime")}</dt>
      <dd>{job.preferredTime ? date.format(new Date(job.preferredTime)) : t("noPreferredTime")}</dd>
      {address ? (
        <>
          <dt className="text-muted">{t("address")}</dt>
          <dd className="break-words">{address}</dd>
        </>
      ) : null}
      <dt className="text-muted">{t("estimate")}</dt>
      <dd>{job.quotedPriceOre != null ? t("estimateFrom", { price: formatKr(job.quotedPriceOre, locale) }) : t("estimateQuote")}</dd>
      {job.approvedPriceOre != null ? (
        <>
          <dt className="text-muted">{t("agreedPrice")}</dt>
          <dd className="font-semibold">{formatKr(job.approvedPriceOre, locale)}</dd>
        </>
      ) : null}
      {showContact ? (
        <>
          <dt className="text-muted">{t("contact")}</dt>
          <dd className="break-words">
            {job.contactName}, <a href={`tel:${job.contactPhone.replace(/[^+\d]/g, "")}`} className="text-primary underline">{job.contactPhone}</a>
          </dd>
        </>
      ) : null}
      <dt className="text-muted">{t("booked")}</dt>
      <dd>{date.format(new Date(job.createdAt))}</dd>
    </dl>
  );
}

/** Where a job is on its tracker: step n of total, or null once it has ended. */
export function jobProgress(job: Pick<JobRow, "status" | "serviceType">): { n: number; total: number } | null {
  if (job.status === "rejected" || job.status === "cancelled") return null;
  const steps = trackerSteps(job.serviceType);
  const i = steps.indexOf(job.status);
  return i < 0 ? null : { n: i + 1, total: steps.length };
}

/** The part name the customer booked, stored after " · " in device_model. */
export function bookedPart(deviceModel: string | null): string | null {
  const i = deviceModel?.lastIndexOf(" · ") ?? -1;
  return deviceModel && i > 0 ? deviceModel.slice(i + 3) : null;
}

export async function shopNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const profiles = await Promise.all(unique.map((id) => getPartnerProfile(id)));
  const names = new Map<string, string>();
  profiles.forEach((p, i) => {
    if (p && p !== "missing") names.set(unique[i], p.name);
  });
  return names;
}

/** One booking in a customer's list: status, progress, shop, payment and actions. */
export async function BookingCard({
  job,
  shopName,
  paidAt,
  locale,
}: {
  job: JobRow;
  shopName: string | null;
  paidAt: string | null;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const date = dateTimeFormat(locale);
  const progress = jobProgress(job);
  const ended = job.status === "rejected" || job.status === "cancelled";
  return (
    <li className="surface flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={{ pathname: "/booking", query: { id: job.id } }} className="link text-lg">
          {job.reference}
        </Link>
        <StatusBadge status={job.status} label={t(`status.${job.status}`)} />
      </div>
      <p className="font-medium">{[job.category, [job.brand, job.deviceModel].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}</p>
      {shopName ? <p className="text-sm text-muted">{t("shopName", { name: shopName })}</p> : null}
      {progress ? (
        <div>
          <p className="text-sm font-semibold">{t("progress", progress)}</p>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-card" role="progressbar" aria-valuemin={0}
            aria-valuemax={progress.total} aria-valuenow={progress.n} aria-label={t("progress", progress)}>
            <div className={`h-full rounded-full ${job.status === "completed" ? "bg-success" : "bg-secondary"}`}
              style={{ width: `${Math.round((progress.n / progress.total) * 100)}%` }} />
          </div>
        </div>
      ) : null}
      <p className="text-sm text-muted">
        {t("lastUpdate", { date: date.format(new Date(job.statusChangedAt)) })} · {t("bookedOn", { date: date.format(new Date(job.createdAt)) })}
      </p>
      {!ended ? (
        <p className={paidAt ? "badge-success self-start" : "badge-neutral self-start"}>
          {paidAt ? t("paidAtShop", { date: date.format(new Date(paidAt)) }) : t("notPaidYet")}
        </p>
      ) : null}
      <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <Link href={{ pathname: "/booking", query: { id: job.id } }} className="link">
          {t("openTracker")}
        </Link>
        {job.status === "completed" || job.status === "cancelled" ? (
          <Link href={{ pathname: "/book", query: { partner: job.partnerId, again: job.id } }} className="link"
            aria-label={t("bookAgainFor", { ref: job.reference })}>
            {t("bookAgain")}
          </Link>
        ) : null}
      </p>
    </li>
  );
}

/**
 * Repair record ("repair passport"): a summary built only from what the
 * booking records hold. Nothing is filled in that the shop did not record.
 */
export async function RepairRecord({
  job,
  history,
  shopName,
  locale,
}: {
  job: JobRow;
  history: History;
  shopName: string | null;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const date = dateTimeFormat(locale);
  const supabase = await createClient();
  const { data } = await supabase.from("repair_jobs").select("paid_at").eq("id", job.id).maybeSingle();
  const paidAt = (data?.paid_at as string | null | undefined) ?? null;
  const completedAt = history.find((h) => h.status === "completed")?.created_at ?? null;
  const part = bookedPart(job.deviceModel);
  const device = [job.brand, part ? job.deviceModel!.slice(0, job.deviceModel!.lastIndexOf(" · ")) : job.deviceModel].filter(Boolean).join(" ");
  const price = job.approvedPriceOre ?? job.quotedPriceOre;
  const rows: [string, string][] = [
    [t("record.reference"), job.reference],
    [t("record.device"), device || "–"],
    [t("record.shop"), shopName ?? t("shopUnavailable")],
    [t("record.work"), job.category],
    [t("record.parts"), part ?? t("record.partsNone")],
    [t("record.price"), price != null ? formatKr(price, locale) : "–"],
    [t("record.payment"), paidAt ? t("paidAtShop", { date: date.format(new Date(paidAt)) }) : t("notPaidYet")],
    [t("record.completed"), completedAt ? date.format(new Date(completedAt)) : t("record.notCompleted")],
  ];
  return (
    <section aria-labelledby="record-heading" className="flex flex-col gap-4 rounded-card border border-border bg-background p-5">
      <h2 id="record-heading" className="text-lg font-semibold">{t("record.heading")}</h2>
      <p className="text-sm text-muted">{t("record.intro")}</p>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-sm font-semibold">{k}</dt>
            <dd className="break-words text-sm">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="alert-info">
          <p className="font-semibold">{t("record.warranty")}</p>
          <p>{t("record.warrantyText")}</p>
        </div>
        <div className="alert-info">
          <p className="font-semibold">{t("record.complaints")}</p>
          <p>{t("record.complaintsText", { email: SITE.contactEmail })}</p>
        </div>
      </div>
    </section>
  );
}
