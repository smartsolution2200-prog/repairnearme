import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireArea } from "@/lib/auth/access";
import { areaPageMetadata, initAuthPage } from "@/lib/auth/page";

export function generateMetadata({ params }: PageProps<"/[locale]/admin">) {
  return areaPageMetadata(params, "admin");
}

// Admin navigation from the spec (section 2.C). Sections not in LIVE_SECTIONS are built later.
const SECTIONS = [
  "dashboard", "liveMarketplace", "customers", "partnerShops", "technicians",
  "businessAccounts", "allJobs", "jobAllocation", "pickupDelivery", "liveMap",
  "payments", "commissions", "partnerPayouts", "discounts", "reviews",
  "support", "disputes", "reports", "notifications", "websiteContent",
  "categories", "pricingRules", "serviceAreas", "settings", "auditLogs",
] as const;

const LIVE_SECTIONS = {
  customers: "/admin/users",
  partnerShops: "/admin/partners",
  allJobs: "/admin/jobs",
  jobAllocation: "/admin/jobs",
} as const;

export default async function AdminPage({
  params,
}: PageProps<"/[locale]/admin">) {
  const { locale } = await initAuthPage(params);
  const t = await getTranslations({ locale, namespace: "Areas" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("admin.loading")}</p>}>
        <AdminDetails locale={locale} />
      </Suspense>
    </div>
  );
}

async function AdminDetails({ locale }: { locale: Locale }) {
  // Server-side check: visitors log in; signed-in non-admins get a 404.
  await requireArea("admin", locale);
  const t = await getTranslations({ locale, namespace: "Areas" });
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{t("admin.title")}</h1>
      <p className="text-muted">{t("admin.intro")}</p>
      <section aria-labelledby="admin-sections-heading">
        <h2 id="admin-sections-heading" className="text-lg font-semibold">
          {t("admin.sectionsHeading")}
        </h2>
        <p className="mt-1 text-muted">{t("admin.sectionsNote")}</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SECTIONS.map((key) => {
            const href = LIVE_SECTIONS[key as keyof typeof LIVE_SECTIONS];
            return (
              <li key={key}>
                {href ? (
                  <Link
                    href={href}
                    className="flex min-h-11 flex-col justify-center rounded-card border border-primary bg-card px-4 py-3 hover:bg-background"
                  >
                    <span className="font-semibold underline">{t(`admin.sections.${key}`)}</span>
                  </Link>
                ) : (
                  <div className="flex min-h-11 flex-col justify-center rounded-card border border-border bg-card px-4 py-3">
                    <span className="font-semibold">{t(`admin.sections.${key}`)}</span>
                    <span className="text-sm text-muted">{t("notAvailableYet")}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
