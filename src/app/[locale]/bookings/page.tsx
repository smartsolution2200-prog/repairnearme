import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { JOB_SELECT, toJob } from "@/lib/jobs/load";
import LiveRefresh from "@/components/live/LiveRefresh";
import { BookingCard, shopNames } from "@/components/jobs/JobParts";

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
    .select(`${JOB_SELECT}, paid_at`)
    .eq("customer_id", result.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("bookings load failed", error.code);
    return <p role="alert" className="alert-danger">{t("loadError")}</p>;
  }
  const jobs = (data ?? []).map((r) => toJob(r as Record<string, unknown>, locale));
  if (!jobs.length) {
    return (
      <div className="surface-muted flex flex-col gap-4">
        <p>{t("noBookings")}</p>
        <Link href="/find-repair" className="btn-primary self-start">
          {t("findRepair")}
        </Link>
      </div>
    );
  }
  const names = await shopNames(jobs.map((j) => j.partnerId));
  return (
    <>
    <LiveRefresh label={t("liveUpdated")} sources={[{ table: "repair_jobs", filter: `customer_id=eq.${result.user.id}` }]} />
    <ul className="flex flex-col gap-4">
      {jobs.map((j, i) => (
        <BookingCard key={j.id} job={j} shopName={names.get(j.partnerId) ?? null}
          paidAt={((data ?? [])[i] as Record<string, unknown>).paid_at as string | null} locale={locale} />
      ))}
    </ul>
    </>
  );
}
