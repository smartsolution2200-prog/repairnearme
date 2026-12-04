import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { dateTimeFormat, JOB_SELECT, toJob } from "@/lib/jobs/load";
import LiveRefresh from "@/components/live/LiveRefresh";
import { StatusBadge } from "@/components/jobs/JobParts";

export async function generateMetadata({ params }: PageProps<"/[locale]/bookings">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return { title: t("myBookings"), robots: { index: false } };
}

export default async function BookingsPage({ params }: PageProps<"/[locale]/bookings">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Jobs" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">{t("myBookings")}</h1>
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Bookings locale={locale} />
      </Suspense>
    </div>
  );
}

async function Bookings({ locale }: { locale: Locale }) {
  const result = await getUserAccess();
  if (!result) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/bookings` } }, locale });
  const t = await getTranslations({ locale, namespace: "Jobs" });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("repair_jobs")
    .select(JOB_SELECT)
    .eq("customer_id", result.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("bookings load failed", error.code);
    return <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">{t("loadError")}</p>;
  }
  const jobs = (data ?? []).map((r) => toJob(r as Record<string, unknown>, locale));
  const date = dateTimeFormat(locale);
  if (!jobs.length) {
    return (
      <div className="flex flex-col gap-4 rounded-card border border-border p-6">
        <p>{t("noBookings")}</p>
        <Link href="/find-repair" className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover">
          {t("findRepair")}
        </Link>
      </div>
    );
  }
  return (
    <>
    <LiveRefresh label={t("liveUpdated")} sources={[{ table: "repair_jobs", filter: `customer_id=eq.${result.user.id}` }]} />
    <ul className="flex flex-col gap-4">
      {jobs.map((j) => (
        <li key={j.id} className="flex flex-col gap-2 rounded-card border border-border p-5">
          <p className="flex flex-wrap items-center gap-3">
            <Link href={{ pathname: "/booking", query: { id: j.id } }} className="text-lg font-semibold text-primary underline">
              {j.reference}
            </Link>
            <StatusBadge status={j.status} label={t(`status.${j.status}`)} />
          </p>
          <p>{[j.category, [j.brand, j.deviceModel].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}</p>
          <p className="text-sm text-muted">{t("bookedOn", { date: date.format(new Date(j.createdAt)) })}</p>
          {j.status === "completed" || j.status === "cancelled" ? (
            <p>
              <Link href={{ pathname: "/book", query: { partner: j.partnerId, again: j.id } }} className="text-sm font-semibold text-primary underline"
                aria-label={t("bookAgainFor", { ref: j.reference })}>
                {t("bookAgain")}
              </Link>
            </p>
          ) : null}
        </li>
      ))}
    </ul>
    </>
  );
}
