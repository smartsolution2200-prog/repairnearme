import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { JOB_SELECT, toJob } from "@/lib/jobs/load";
import { isOpen } from "@/lib/jobs/status";
import { BookingCard, shopNames } from "@/components/jobs/JobParts";
import LiveRefresh from "@/components/live/LiveRefresh";

export async function generateMetadata({ params }: PageProps<"/[locale]/track">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Pages.track" });
  return { title: t("title"), description: t("intro"), ...pageAddress(locale, "/track") };
}

export default async function TrackPage({ params, searchParams }: PageProps<"/[locale]/track">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Pages.track" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-lg leading-8 text-muted">{t("intro")}</p>
      </header>
      <Suspense fallback={<p className="text-muted" role="status">…</p>}>
        <Repairs locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Only the signed-in customer's own repairs (filtered here and by RLS). */
async function Repairs({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "Pages.track" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const sp = await searchParams;
  const ref = typeof sp.ref === "string" ? sp.ref.trim().toUpperCase().slice(0, 40) : "";
  const result = await getUserAccess();
  if (!result) {
    const next = `/${locale}/track`;
    return (
      <div className="surface-muted flex flex-col gap-4">
        <p>{t("loggedOut")}</p>
        <div className="flex flex-wrap gap-3">
          <Link href={{ pathname: "/login", query: { next } }} className="btn-primary">{t("login")}</Link>
          <Link href={{ pathname: "/signup", query: { next } }} className="btn-outline">{t("signup")}</Link>
        </div>
      </div>
    );
  }
  const supabase = await createClient();
  if (ref) {
    const { data } = await supabase.from("repair_jobs").select("id").eq("customer_id", result.user.id).eq("reference", ref).maybeSingle();
    if (data?.id) return redirect({ href: { pathname: "/booking", query: { id: data.id as string } }, locale });
  }
  const { data, error } = await supabase
    .from("repair_jobs")
    .select(`${JOB_SELECT}, paid_at`)
    .eq("customer_id", result.user.id)
    .order("status_changed_at", { ascending: false })
    .limit(50);
  const rows = (data ?? []) as Record<string, unknown>[];
  const jobs = rows.map((r) => ({ job: toJob(r, locale), paidAt: (r.paid_at as string | null) ?? null }));
  const active = jobs.filter((j) => isOpen(j.job.status));
  const finished = jobs.filter((j) => !isOpen(j.job.status)).slice(0, 5);
  const names = await shopNames(jobs.map((j) => j.job.partnerId));
  return (
    <>
      <form method="get" className="surface flex flex-col gap-2" role="search">
        <label htmlFor="track-ref" className="font-semibold">{t("lookupLabel")}</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id="track-ref" name="ref" defaultValue={ref} maxLength={40} autoComplete="off" aria-describedby="track-ref-hint"
            className="field sm:flex-1" />
          <button type="submit" className="btn-primary">{t("lookupSubmit")}</button>
        </div>
        <p id="track-ref-hint" className="text-sm text-muted">{t("lookupHint")}</p>
        {ref ? <p role="alert" className="alert-warning">{t("notFound")}</p> : null}
      </form>
      {error ? <p role="alert" className="alert-danger">{t("loadError")}</p> : null}
      <LiveRefresh label={tj("liveUpdated")} sources={[{ table: "repair_jobs", filter: `customer_id=eq.${result.user.id}` }]} />
      <section aria-labelledby="active-heading" className="flex flex-col gap-3">
        <h2 id="active-heading" className="text-2xl font-bold tracking-tight">{t("activeHeading")}</h2>
        {active.length ? (
          <ul className="flex flex-col gap-4">
            {active.map(({ job, paidAt }) => (
              <BookingCard key={job.id} job={job} paidAt={paidAt} shopName={names.get(job.partnerId) ?? null} locale={locale} />
            ))}
          </ul>
        ) : (
          <div className="surface-muted flex flex-col gap-3">
            <p>{t("noActive")}</p>
            <Link href="/find-repair" className="btn-primary self-start">{tj("findRepair")}</Link>
          </div>
        )}
      </section>
      {finished.length ? (
        <section aria-labelledby="finished-heading" className="flex flex-col gap-3">
          <h2 id="finished-heading" className="text-2xl font-bold tracking-tight">{t("finishedHeading")}</h2>
          <ul className="flex flex-col gap-4">
            {finished.map(({ job, paidAt }) => (
              <BookingCard key={job.id} job={job} paidAt={paidAt} shopName={names.get(job.partnerId) ?? null} locale={locale} />
            ))}
          </ul>
        </section>
      ) : null}
      <p><Link href="/bookings" className="link">{t("cta")}</Link></p>
    </>
  );
}
