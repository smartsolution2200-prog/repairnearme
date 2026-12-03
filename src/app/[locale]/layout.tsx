import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import AuthNav from "@/components/auth/AuthNav";
import { Suspense } from "react";
import "../globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return {
    title: t("title"),
    description: t("description"),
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
  // Send only the texts that client components use. Everything else
  // (e.g. the admin area's texts) stays on the server.
  const allMessages = await getMessages();
  const clientMessages = {
    Auth: allMessages.Auth,
    LanguageSwitcher: allMessages.LanguageSwitcher,
  };

  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        <NextIntlClientProvider messages={clientMessages}>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
          >
            {t("skipToContent")}
          </a>
          <header className="border-b border-border">
            <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 sm:px-6">
              <Link
                href="/"
                aria-label={t("homeLink")}
                className="text-lg font-bold tracking-tight text-foreground"
              >
                {t.rich("brandMark", {
                  accent: (chunks) => (
                    <span className="text-primary">{chunks}</span>
                  ),
                })}
              </Link>
              <div className="flex flex-wrap items-center gap-1">
                {/* Reads the session per request, so it streams in. */}
                <Suspense
                  fallback={
                    <span aria-hidden="true" className="inline-block h-11 w-24" />
                  }
                >
                  <AuthNav locale={locale} />
                </Suspense>
                <LanguageSwitcher />
              </div>
            </div>
          </header>
          <main id="main" tabIndex={-1} className="flex flex-1 flex-col">
            {children}
          </main>
          <footer className="border-t border-border">
            <p className="mx-auto w-full max-w-5xl px-4 py-6 text-sm text-muted sm:px-6">
              {t("footer")}
            </p>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
