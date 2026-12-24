import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireArea } from "@/lib/auth/access";
import { areaPageMetadata, initAuthPage } from "@/lib/auth/page";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import Icon, { type IconName } from "@/components/site/Icon";
import WebshopToggle from "@/components/admin/WebshopToggle";

export function generateMetadata({ params }: PageProps<"/[locale]/admin">) {
  return areaPageMetadata(params, "admin");
}

// Admin navigation from the spec (section 2.C). Sections not in LIVE_SECTIONS are built later.
const SECTIONS = [
  "dashboard", "liveMarketplace", "repairTasks", "customers", "partnerShops", "technicians", "contracts",
  "businessAccounts", "allJobs", "jobAllocation", "pickupDelivery", "kiosks", "liveMap",
  "payments", "partsShop", "commissions", "partnerPayouts", "discounts", "reviews",
  "support", "messages", "disputes", "reports", "notifications", "websiteContent",
  "categories", "pricingRules", "serviceAreas", "settings", "auditLogs",
] as const;

const LIVE_SECTIONS = {
  customers: "/admin/users",
  partnerShops: "/admin/partners",
  allJobs: "/admin/jobs",
  jobAllocation: "/admin/jobs",
  reviews: "/admin/reviews",
  support: "/admin/support",
  messages: "/admin/messages",
  liveMarketplace: "/partner/board",
  repairTasks: "/admin/tasks",
  liveMap: "/admin/map",
  technicians: "/admin/technicians",
  contracts: "/admin/contracts",
  notifications: "/admin/notifications",
  payments: "/admin/payments",
  partsShop: "/admin/parts",
  disputes: "/admin/support",
  auditLogs: "/admin/audit",
  businessAccounts: "/admin/business",
  categories: "/admin/catalogue",
  serviceAreas: "/admin/service-areas",
  commissions: "/admin/commissions",
  pricingRules: "/admin/prices",
  partnerPayouts: "/admin/commissions/statements",
  discounts: "/admin/discounts",
  settings: "/admin/settings",
  websiteContent: "/admin/content",
  pickupDelivery: "/admin/delivery",
  kiosks: "/admin/kiosks",
  reports: "/admin/reports",
} as const;

// One icon per section; the colour shows the area at a glance:
// orange = repair jobs, blue = people, green = money,
// purple = customer contact, grey = content and settings.
const GROUP_COLOUR = {
  jobs: "bg-orange-100 text-orange-700",
  people: "bg-blue-100 text-blue-700",
  money: "bg-emerald-100 text-emerald-700",
  contact: "bg-violet-100 text-violet-700",
  setup: "bg-slate-200 text-slate-700",
} as const;

const SECTION_ICON: Record<string, { icon: IconName; group: keyof typeof GROUP_COLOUR }> = {
  liveMarketplace: { icon: "board", group: "jobs" },
  repairTasks: { icon: "handshake", group: "jobs" },
  allJobs: { icon: "wrench", group: "jobs" },
  jobAllocation: { icon: "handshake", group: "jobs" },
  pickupDelivery: { icon: "truck", group: "jobs" },
  liveMap: { icon: "map", group: "jobs" },
  customers: { icon: "users", group: "people" },
  partnerShops: { icon: "store", group: "people" },
  technicians: { icon: "technician", group: "people" },
  contracts: { icon: "pen", group: "people" },
  businessAccounts: { icon: "building", group: "people" },
  payments: { icon: "card", group: "money" },
  partsShop: { icon: "cart", group: "money" },
  commissions: { icon: "percent", group: "money" },
  partnerPayouts: { icon: "coins", group: "money" },
  kiosks: { icon: "store", group: "jobs" },
  discounts: { icon: "tag", group: "money" },
  reviews: { icon: "star", group: "contact" },
  support: { icon: "shield", group: "contact" },
  messages: { icon: "chat", group: "contact" },
  disputes: { icon: "alert", group: "contact" },
  notifications: { icon: "bell", group: "contact" },
  reports: { icon: "chart", group: "setup" },
  websiteContent: { icon: "pen", group: "setup" },
  categories: { icon: "grid", group: "setup" },
  pricingRules: { icon: "tag", group: "setup" },
  serviceAreas: { icon: "pin", group: "setup" },
  settings: { icon: "gear", group: "setup" },
  auditLogs: { icon: "list", group: "setup" },
};

function SectionIcon({ section }: { section: string }) {
  const s = SECTION_ICON[section] ?? { icon: "wrench" as IconName, group: "setup" as const };
  return (
    <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${GROUP_COLOUR[s.group]}`}>
      <Icon name={s.icon} className="h-6 w-6" />
    </span>
  );
}

type Stats = {
  accounts: number;
  customers_with_bookings: number;
  partners_approved: number;
  partners_pending: number;
  partners_active_30d: number;
  jobs_total: number;
  jobs_open: number;
  jobs_awaiting_provider: number;
  jobs_completed: number;
  jobs_cancelled: number;
  avg_completed_price_ore: number | null;
  avg_completion_hours: number | null;
  reviews_total: number;
  reviews_hidden: number;
  avg_rating: number | null;
};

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
      <h1 className="page-title">{t("admin.title")}</h1>
      <p>
        <Link href="/partner/board" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-ink px-5 font-bold text-white shadow transition-colors hover:bg-primary">
          <Icon name="board" className="h-5 w-5" />
          {t("admin.trackerBoard")}
        </Link>
      </p>
      <p className="text-muted">{t("admin.intro")}</p>
      <WebshopToggle locale={locale === "en" ? "en" : "da"} back="dashboard" />
      <AdminStats locale={locale} />
      <section aria-labelledby="admin-sections-heading">
        <h2 id="admin-sections-heading" className="text-lg font-semibold">
          {t("admin.sectionsHeading")}
        </h2>
        <p className="mt-1 text-muted">{t("admin.sectionsNote")}</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SECTIONS.filter((key) => key !== "dashboard").map((key) => {
            const href = LIVE_SECTIONS[key as keyof typeof LIVE_SECTIONS];
            return (
              <li key={key}>
                {href ? (
                  <Link
                    href={href}
                    className="group flex min-h-16 items-center gap-3 rounded-card border border-border bg-background px-3 py-2.5 transition hover:border-primary hover:shadow-md"
                  >
                    <SectionIcon section={key} />
                    <span className="flex-1 font-semibold text-ink group-hover:text-primary">{t(`admin.sections.${key}`)}</span>
                    <Icon name="arrowRight" className="h-5 w-5 shrink-0 text-muted group-hover:text-primary" />
                  </Link>
                ) : (
                  <div className="flex min-h-16 items-center gap-3 rounded-card border border-dashed border-border bg-card px-3 py-2.5 opacity-80">
                    <SectionIcon section={key} />
                    <span>
                      <span className="block font-semibold">{t(`admin.sections.${key}`)}</span>
                      <span className="block text-sm text-muted">{t("notAvailableYet")}</span>
                    </span>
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

// The dashboard numbers (spec section 16). The database refuses non-admins.
async function AdminStats({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Areas" });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_dashboard_stats");
  if (error) console.error("admin stats failed", error.code);
  const s = (Array.isArray(data) ? data[0] : data) as Stats | undefined;
  const num = new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", { maximumFractionDigits: 1 });
  const none = t("admin.stats.none");
  const tiles: { key: string; value: string; href?: string }[] = s
    ? [
        { key: "accounts", value: num.format(s.accounts), href: "/admin/users" },
        { key: "customersWithBookings", value: num.format(s.customers_with_bookings) },
        { key: "partnersApproved", value: num.format(s.partners_approved), href: "/admin/partners" },
        { key: "partnersPending", value: num.format(s.partners_pending), href: "/admin/partners" },
        { key: "partnersActive", value: num.format(s.partners_active_30d) },
        { key: "jobsTotal", value: num.format(s.jobs_total), href: "/admin/jobs?show=open" },
        { key: "jobsOpen", value: num.format(s.jobs_open), href: "/admin/jobs?show=open" },
        { key: "jobsAwaiting", value: num.format(s.jobs_awaiting_provider), href: "/admin/jobs" },
        { key: "jobsCompleted", value: num.format(s.jobs_completed), href: "/admin/jobs?show=closed" },
        { key: "jobsCancelled", value: num.format(s.jobs_cancelled), href: "/admin/jobs?show=closed" },
        { key: "avgPrice", value: s.avg_completed_price_ore === null ? none : formatKr(Number(s.avg_completed_price_ore), locale) },
        { key: "avgHours", value: s.avg_completion_hours === null ? none : t("admin.stats.hours", { n: num.format(Number(s.avg_completion_hours)) }) },
        { key: "reviews", value: num.format(s.reviews_total), href: "/admin/reviews" },
        { key: "reviewsHidden", value: num.format(s.reviews_hidden), href: "/admin/reviews?show=hidden" },
        { key: "avgRating", value: s.avg_rating === null ? none : t("admin.stats.rating", { n: num.format(Number(s.avg_rating)) }) },
      ]
    : [];
  return (
    <section aria-labelledby="admin-stats-heading" className="flex flex-col gap-3">
      <h2 id="admin-stats-heading" className="text-lg font-semibold">{t("admin.sections.dashboard")}</h2>
      {s ? (
        <dl className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {tiles.map(({ key, value, href }) => (
            <div key={key} className="flex min-w-0 flex-col-reverse justify-end gap-1 break-words rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] px-4 py-3">
              <dt className="text-sm text-muted">
                {href ? <Link href={href} className="underline">{t(`admin.stats.${key}`)}</Link> : t(`admin.stats.${key}`)}
              </dt>
              <dd className="text-2xl font-bold">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="rounded-card border border-border p-4 text-muted">{t("admin.stats.error")}</p>
      )}
      <p className="text-sm text-muted">{t("admin.stats.moneyNote")}</p>
    </section>
  );
}
