import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import type { Locale } from "@/i18n/routing";

// Placeholder homepage. No providers, prices, search results or stats are
// shown until real data exists (CLAUDE.md honesty rules).
export default function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = use(params);
  setRequestLocale(locale as Locale);
  const t = useTranslations("HomePage");

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-8 px-4 py-12 sm:px-6 sm:py-20">
      <section aria-labelledby="hero-heading" className="flex flex-col gap-4">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">
          {t("brand")}
        </p>
        <h1
          id="hero-heading"
          className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl"
        >
          {t("tagline")}
        </h1>
        <p className="max-w-2xl text-lg leading-8 text-muted">{t("intro")}</p>
      </section>

      <section
        aria-labelledby="status-heading"
        className="max-w-2xl rounded-card border border-border bg-card p-6"
      >
        <h2 id="status-heading" className="text-lg font-semibold">
          {t("statusTitle")}
        </h2>
        <p className="mt-2 text-muted">{t("statusBody")}</p>
      </section>
    </div>
  );
}
