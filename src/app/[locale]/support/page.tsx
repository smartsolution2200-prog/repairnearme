import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { canAccess } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat } from "@/lib/jobs/load";
import { openCase, replyCase, setCaseStatus } from "@/lib/support/actions";
import {
  CASE_BADGE, CASE_SELECT, CASE_STATUSES, CASE_TOPICS, type CaseMessage, type CaseRow, caseNumber, one,
} from "@/lib/support/cases";
import LiveRefresh from "@/components/live/LiveRefresh";
import { FormMessage } from "@/components/auth/FormParts";

const CARD = "flex flex-col gap-4 rounded-card border border-border p-5";
const INPUT = "min-h-11 rounded-lg border border-muted bg-background px-3 text-base text-foreground";
const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";

type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: PageProps<"/[locale]/support">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Support" });
  return { title: t("title"), robots: { index: false } };
}

export default async function SupportPage({ params, searchParams }: PageProps<"/[locale]/support">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Support" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Support locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function StatusLabel({ status, label }: { status: CaseRow["status"]; label: string }) {
  return <span className={`inline-flex rounded-full border px-3 py-0.5 text-sm font-semibold ${CASE_BADGE[status]}`}>{label}</span>;
}

async function Support({ locale, searchParams }: { locale: Locale; searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const result = await getUserAccess();
  if (!result) {
    const next = typeof sp.job === "string" ? `/${locale}/support?job=${encodeURIComponent(sp.job)}` : `/${locale}/support`;
    return redirect({ href: { pathname: "/login", query: { next } }, locale });
  }
  const id = Number(sp.id);
  if (Number.isSafeInteger(id) && id > 0) return <CaseDetail locale={locale} id={id} sp={sp} userId={result.user.id} isAdmin={canAccess(result.access, "admin")} />;
  return <CaseList locale={locale} sp={sp} userId={result.user.id} />;
}

async function CaseList({ locale, sp, userId }: { locale: Locale; sp: SP; userId: string }) {
  const t = await getTranslations({ locale, namespace: "Support" });
  const supabase = await createClient();
  const jobId = typeof sp.job === "string" && /^[0-9a-f-]{36}$/.test(sp.job) ? sp.job : null;
  const [casesRes, jobRes, mineRes] = await Promise.all([
    supabase.from("support_tickets").select(CASE_SELECT).eq("created_by", userId).order("updated_at", { ascending: false }).limit(100),
    jobId ? supabase.from("repair_jobs").select("id, reference").eq("id", jobId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    supabase.from("repair_jobs").select("id, reference").eq("customer_id", userId).order("created_at", { ascending: false }).limit(50),
  ]);
  const error = casesRes.error || jobRes.error || mineRes.error;
  if (error) console.error("support load failed", casesRes.error?.code, jobRes.error?.code, mineRes.error?.code);
  const cases = (casesRes.data ?? []) as CaseRow[];
  const job = jobRes.data as { id: string; reference: string } | null;
  const myJobs = (mineRes.data ?? []) as { id: string; reference: string }[];
  const date = dateTimeFormat(locale);
  const errorKey = sp.error === "message" ? "errorMessage" : sp.error === "topic" ? "errorTopic" : sp.error === "tooMany" ? "errorTooMany" : sp.error ? "error" : null;

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      <p className="text-muted">{t("intro")}</p>
      {errorKey ? <FormMessage tone="error">{t(errorKey)}</FormMessage> : null}
      {error ? <FormMessage tone="error">{t("loadError")}</FormMessage> : null}

      <form action={openCase} className={CARD} aria-labelledby="new-case-heading">
        <h2 id="new-case-heading" className="text-lg font-semibold">{t("newHeading")}</h2>
        <input type="hidden" name="locale" value={locale} />
        {job ? (
          <>
            <input type="hidden" name="jobId" value={job.id} />
            <p>{t("aboutBooking", { ref: job.reference })}</p>
          </>
        ) : myJobs.length ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="case-job" className="text-sm font-semibold">{t("bookingLabel")}</label>
            <select id="case-job" name="jobId" className={INPUT} defaultValue="">
              <option value="">{t("noBooking")}</option>
              {myJobs.map((j) => <option key={j.id} value={j.id}>{j.reference}</option>)}
            </select>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="case-topic" className="text-sm font-semibold">{t("topicLabel")}</label>
          <select id="case-topic" name="topic" className={INPUT} required defaultValue={job ? "booking" : ""}>
            <option value="" disabled>{t("topicChoose")}</option>
            {CASE_TOPICS.map((k) => <option key={k} value={k}>{t(`topics.${k}`)}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="case-message" className="text-sm font-semibold">{t("messageLabel")}</label>
          <textarea id="case-message" name="message" rows={5} minLength={10} maxLength={2000} required aria-describedby="case-hint"
            className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground" />
          <p id="case-hint" className="text-sm text-muted">{t("messageHint")}</p>
        </div>
        <div>
          <button type="submit" className={BUTTON}>{t("send")}</button>
        </div>
      </form>

      <section aria-labelledby="my-cases-heading" className="flex flex-col gap-3">
        <h2 id="my-cases-heading" className="text-lg font-semibold">{t("myCases")}</h2>
        {cases.length ? (
          <ul className="flex flex-col gap-3">
            {cases.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 rounded-card border border-border p-4">
                <p className="flex flex-wrap items-center gap-3">
                  <Link href={{ pathname: "/support", query: { id: String(c.id) } }} className="font-semibold text-primary underline">
                    {caseNumber(c.id)} · {t(`topics.${c.topic}`)}
                  </Link>
                  <StatusLabel status={c.status} label={t(`status.${c.status}`)} />
                </p>
                <p className="text-sm text-muted">
                  {one(c.job)?.reference ? `${one(c.job)?.reference} · ` : ""}{t("updated", { date: date.format(new Date(c.updated_at)) })}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t("noCases")}</p>
        )}
      </section>
      <p className="text-sm text-muted">{t("privacyNote")}</p>
    </>
  );
}

async function CaseDetail({ locale, id, sp, userId, isAdmin }: { locale: Locale; id: number; sp: SP; userId: string; isAdmin: boolean }) {
  const t = await getTranslations({ locale, namespace: "Support" });
  const supabase = await createClient();
  const [caseRes, msgRes] = await Promise.all([
    supabase.from("support_tickets").select(CASE_SELECT).eq("id", id).maybeSingle(),
    supabase.from("support_ticket_messages").select("id, sender_kind, body, created_at").eq("ticket_id", id).order("id"),
  ]);
  if (caseRes.error || msgRes.error) {
    console.error("support case load failed", caseRes.error?.code, msgRes.error?.code);
    return <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">{t("loadError")}</p>;
  }
  // RLS returns nothing for cases that are not the user's.
  const c = caseRes.data as CaseRow | null;
  if (!c) notFound();
  const messages = (msgRes.data ?? []) as CaseMessage[];
  const mine = c.created_by === userId;
  const me = mine ? c.opener_kind : "admin";
  const date = dateTimeFormat(locale);
  const ref = one(c.job)?.reference;
  const shop = one(c.partner)?.display_name;

  return (
    <>
      <p>
        <Link href={mine ? "/support" : "/admin/support"} className="text-sm font-semibold text-primary underline">
          {mine ? t("backToSupport") : t("backToAdmin")}
        </Link>
      </p>
      {sp.done === "opened" ? <FormMessage tone="success">{t("openedNotice")}</FormMessage> : null}
      {sp.done === "reply" ? <FormMessage tone="success">{t("replyNotice")}</FormMessage> : null}
      {sp.done === "status" ? <FormMessage tone="success">{t("statusNotice")}</FormMessage> : null}
      {sp.error === "empty" ? <FormMessage tone="error">{t("errorEmpty")}</FormMessage> : sp.error ? <FormMessage tone="error">{t("error")}</FormMessage> : null}
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-muted">{caseNumber(c.id)}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t(`topics.${c.topic}`)}</h1>
        <LiveRefresh label={t("liveUpdated")} sources={[
          { table: "support_tickets", filter: `id=eq.${c.id}` },
          { table: "support_ticket_messages", filter: `ticket_id=eq.${c.id}` },
        ]} />
        <p className="flex flex-wrap items-center gap-3">
          <StatusLabel status={c.status} label={t(`status.${c.status}`)} />
          <span className="text-sm text-muted">{t("openedOn", { date: date.format(new Date(c.created_at)) })}</span>
        </p>
        {ref && c.job_id ? (
          <p>
            <Link href={{ pathname: "/booking", query: { id: c.job_id } }} className="font-semibold text-primary underline">
              {t("bookingLink", { ref })}
            </Link>
            {isAdmin && shop ? <span className="text-muted"> · {shop}</span> : null}
          </p>
        ) : null}
        {isAdmin && !mine ? <p className="text-sm text-muted">{t(`openedBy.${c.opener_kind}`)}</p> : null}
      </header>

      <section aria-labelledby="case-messages-heading" className={CARD}>
        <h2 id="case-messages-heading" className="text-lg font-semibold">{t("conversation")}</h2>
        <ol className="flex flex-col gap-3">
          {messages.map((m) => (
            <li key={m.id} className={`flex flex-col gap-1 rounded-lg border p-3 ${m.sender_kind === me ? "border-primary bg-background sm:ml-8" : "border-border sm:mr-8"}`}>
              <p className="text-sm font-semibold">
                {m.sender_kind === me ? t("fromYou") : t(`from.${m.sender_kind}`)}
                <span className="font-normal text-muted"> · {date.format(new Date(m.created_at))}</span>
              </p>
              <p className="whitespace-pre-line break-words">{m.body}</p>
            </li>
          ))}
        </ol>
        <form action={replyCase} className="flex flex-col gap-2">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="caseId" value={c.id} />
          <label htmlFor="case-reply" className="text-sm font-semibold">{t("replyLabel")}</label>
          <textarea id="case-reply" name="body" rows={3} maxLength={2000} required aria-describedby="case-reply-hint"
            className="rounded-lg border border-muted bg-background px-3 py-2 text-base text-foreground" />
          <p id="case-reply-hint" className="text-sm text-muted">{mine && c.status === "resolved" ? t("reopenHint") : t("replyHint")}</p>
          <div>
            <button type="submit" className={BUTTON}>{t("replySend")}</button>
          </div>
        </form>
      </section>

      {isAdmin && !mine ? (
        <section aria-labelledby="case-status-heading" className={CARD}>
          <h2 id="case-status-heading" className="text-lg font-semibold">{t("statusHeading")}</h2>
          <div className="flex flex-wrap gap-2">
            {CASE_STATUSES.filter((s) => s !== c.status).map((s) => (
              <form key={s} action={setCaseStatus}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="caseId" value={c.id} />
                <input type="hidden" name="status" value={s} />
                <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-primary px-5 font-semibold text-primary hover:bg-card">
                  {t(`setStatus.${s}`)}
                </button>
              </form>
            ))}
          </div>
        </section>
      ) : null}
      <p className="text-sm text-muted">{t("notificationsNote")}</p>
    </>
  );
}
