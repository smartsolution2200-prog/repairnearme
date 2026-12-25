import type { Locale } from "@/i18n/routing";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Poppins } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getSiteSettings, isPartsShopPublished } from "@/lib/site-settings";
import { getDeviceGroups } from "@/components/site/DeviceCards";
import { getMainCategories } from "@/lib/catalogue";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import AuthNav from "@/components/auth/AuthNav";
import MobileNav, { MainNavBar } from "@/components/site/MainNav";
import Icon from "@/components/site/Icon";
import SiteFooter from "@/components/site/SiteFooter";
import MobileBookBar from "@/components/site/MobileBookBar";
import { KEEP_INSTALL_OFFER } from "@/components/app/InstallApp";
import ShopAlert from "@/components/live/ShopAlert";
import LiveToasts from "@/components/live/LiveToasts";
import NotificationBell from "@/components/live/NotificationBell";
import { Suspense } from "react";
import "../globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Display face for headings (rounded, friendly, bold).
const display = Poppins({
  variable: "--font-display-face",
  subsets: ["latin", "latin-ext"],
  weight: ["600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

import { siteBaseUrl } from "@/lib/site";

export const viewport: Viewport = { themeColor: "#ffffff" };

export async function generateMetadata({
  params,
}: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "Metadata" });
  const base = siteBaseUrl();
  return {
    metadataBase: new URL(base),
    // The site as an app on the home screen (the kiosk page has its own).
    manifest: `/api/app/manifest?l=${locale}`,
    icons: { apple: "/api/app/icon?size=180" },
    appleWebApp: { capable: true, title: "RepairNearMe" },
    title: { default: t("title"), template: `%s | RepairNearMe` },
    description: t("description"),
    openGraph: { type: "website", siteName: "RepairNearMe", locale: locale === "da" ? "da_DK" : "en_GB", title: t("title"), description: t("description") },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Layout" });
  const tHome = await getTranslations({ locale, namespace: "Home" });
  const tNav = await getTranslations({ locale, namespace: "Nav" });
  // Send only the texts that client components use. Everything else
  // (e.g. the admin area's texts) stays on the server.
  const allMessages = await getMessages();
  // Device groups for the header "Categories" menu (same as the device cards).
  const [groups, repairCats, partsPublished] = await Promise.all([
    getDeviceGroups(locale).catch(() => []),
    getMainCategories(locale).catch(() => null),
    isPartsShopPublished().catch(() => false),
  ]);
  const navCategories = groups.map((g) => ({ key: g.key, label: g.label, image: g.image }));
  const navRepairs = (repairCats ?? []).map((c) => ({ slug: c.slug, name: c.name, icon: c.icon }));
  const clientMessages = {
    Auth: allMessages.Auth,
    LanguageSwitcher: allMessages.LanguageSwitcher,
    Nav: allMessages.Nav,
    Search: allMessages.Search,
    Partners: {
      apply: allMessages.Partners.apply,
      settings: allMessages.Partners.settings,
      services: allMessages.Partners.services,
      team: allMessages.Partners.team,
      modelPrices: allMessages.Partners.modelPrices,
    },
    Booking: allMessages.Booking,
    Addresses: allMessages.Addresses,
    Business: allMessages.Business,
    ShopAlert: allMessages.ShopAlert,
    Toasts: allMessages.Toasts,
    Jobs: { status: allMessages.Jobs.status },
    ErrorPage: allMessages.ErrorPage,
  };

  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-page font-sans text-foreground">
        <script dangerouslySetInnerHTML={{ __html: KEEP_INSTALL_OFFER }} />
        <NextIntlClientProvider messages={clientMessages}>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
          >
            {t("skipToContent")}
          </a>
          {/* Wide screens: two rows. The top row scrolls away and the menu row stays (-top-20 = its height). */}
          <header className="sticky top-0 z-40 border-b border-border bg-background shadow-[0_8px_24px_-20px_rgba(45,42,42,0.45)] xl:-top-20 print:static print:hidden">
            <div className="relative mx-auto flex w-full max-w-7xl items-center gap-1 px-3 py-2.5 sm:gap-2 sm:px-6 xl:h-20 xl:gap-6 xl:py-0">
              <Link
                href="/"
                aria-label={t("homeLink")}
                className="mr-auto flex min-h-11 items-center gap-2 font-display text-lg font-bold max-[359px]:text-base sm:text-xl tracking-tight text-ink xl:mr-0 xl:gap-3 xl:text-[1.65rem]"
              >
                <span aria-hidden="true" className="flex h-9 w-9 items-center max-[379px]:hidden justify-center rounded-xl xl:h-12 xl:w-12 xl:rounded-2xl bg-primary text-white shadow-[0_6px_14px_-6px_rgba(229,25,95,0.55)]">
                  <Icon name="wrench" className="h-5 w-5 xl:h-7 xl:w-7" />
                </span>
                <span>
                  {t.rich("brandMark", {
                    accent: (chunks) => (
                      <span className="text-primary">{chunks}</span>
                    ),
                  })}
                </span>
              </Link>
              <form
                action={`/${locale}/find-repair`}
                method="get"
                role="search"
                aria-label={t("searchLink")}
                className="hidden min-w-0 flex-1 items-center gap-2 rounded-full border-2 border-border bg-card p-1 pl-4 transition-colors focus-within:border-primary focus-within:bg-background xl:flex"
              >
                <label htmlFor="header-q" className="sr-only">{tHome("hero.quickLabel")}</label>
                <input id="header-q" name="q" type="search" autoComplete="off" maxLength={200}
                  placeholder={tHome("hero.quickPlaceholder")}
                  className="min-h-10 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted" />
                <button type="submit" aria-label={tHome("hero.submit")} className="flex h-10 w-12 shrink-0 items-center justify-center rounded-full bg-ink text-white transition-colors hover:bg-primary">
                  <Icon name="search" className="h-5 w-5" />
                </button>
              </form>
              <MobileNav categories={navCategories} repairs={navRepairs} parts={partsPublished} />
              <div className="flex items-center gap-1 xl:gap-3">
                <Link
                  href="/find-repair"
                  aria-label={t("searchLink")}
                  title={t("searchLink")}
                  className="hidden h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-card sm:inline-flex xl:hidden"
                >
                  <Icon name="search" className="h-5 w-5" />
                </Link>
                {/* Reads the session per request, so it streams in. */}
                <Suspense
                  fallback={
                    <span aria-hidden="true" className="inline-block h-11 w-11" />
                  }
                >
                  <AuthNav locale={locale} />
                </Suspense>
                <NotificationBell />
                <LanguageSwitcher />
                {/* The two main actions: same size, one outlined and one filled. */}
                <Link href="/find-repair" className="hidden h-10 items-center gap-2 whitespace-nowrap rounded-full border-2 border-ink px-4 text-sm font-semibold text-ink transition-colors hover:border-primary hover:text-primary xl:inline-flex">
                  <Icon name="search" className="h-4 w-4" />
                  {tNav("findBtn")}
                </Link>
                <Link href="/tasks" className="btn-primary hidden h-10 min-h-0 items-center gap-2 whitespace-nowrap border-2 border-primary px-4 text-sm xl:inline-flex">
                  <Icon name="plus" className="h-4 w-4" />
                  {tNav("postBtn")}
                </Link>
              </div>
            </div>
            <div className="hidden border-t border-border xl:block">
              <div className="mx-auto w-full max-w-7xl px-6">
                <MainNavBar categories={navCategories} repairs={navRepairs} parts={partsPublished} />
              </div>
            </div>
          </header>
          <Suspense fallback={null}>
            <Announcement locale={locale} />
          </Suspense>
          <ShopAlert />
          <LiveToasts />
          <main id="main" tabIndex={-1} className="flex flex-1 flex-col">
            {children}
          </main>
          <SiteFooter locale={locale} />
          <MobileBookBar label={tHome("hero.ctaPost")} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

/** The admin's announcement banner (Admin > Website content). */
async function Announcement({ locale }: { locale: Locale }) {
  const text = (await getSiteSettings())[`announcement_${locale}`];
  return text ? (
    <p role="status" className="bg-primary px-4 py-2 text-center text-sm font-semibold text-primary-foreground print:hidden">{text}</p>
  ) : null;
}
