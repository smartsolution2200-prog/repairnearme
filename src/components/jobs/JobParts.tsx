import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { formatKr } from "@/lib/partners/services";
import { dateTimeFormat, type JobRow } from "@/lib/jobs/load";
import { type JobStatus, trackerSteps } from "@/lib/jobs/status";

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
export async function Tracker({ job, history, locale }: { job: JobRow; history: History; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const date = dateTimeFormat(locale);
  const reached = new Map<JobStatus, string>();
  for (const h of history) reached.set(h.status, h.created_at);
  const ended = job.status === "rejected" || job.status === "cancelled";
  const steps = trackerSteps(job.serviceType);
  const currentIndex = steps.indexOf(job.status);
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => {
        const done = !ended && currentIndex >= i;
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
                <span className="sr-only"> {done ? t("stepDone") : t("stepNotYet")}</span>
              </p>
              {done && at ? <p className="text-sm text-muted">{date.format(new Date(at))}</p> : null}
              {current && s !== "completed" ? <p className="text-sm">{t(`next.${s}.${job.serviceType}`)}</p> : null}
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
