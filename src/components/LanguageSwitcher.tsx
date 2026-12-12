"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

// Plain links (work without JavaScript). The current language is marked
// with aria-current; each language name is announced in its own language.
export default function LanguageSwitcher() {
  const t = useTranslations("LanguageSwitcher");
  const locale = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t("label")}>
      <ul className="flex items-center rounded-full border-border text-sm sm:border sm:p-0.5">
        {routing.locales.map((l) => {
          const active = l === locale;
          return (
            <li key={l} className={active ? "hidden sm:block" : undefined}>
              <Link
                href={pathname}
                locale={l}
                lang={l}
                hrefLang={l}
                aria-current={active ? "true" : undefined}
                className={
                  active
                    ? "inline-flex min-h-10 items-center rounded-full bg-ink px-3 font-semibold text-white"
                    : "inline-flex min-h-10 items-center rounded-full px-3 font-medium text-foreground hover:bg-card"
                }
              >
                <span aria-hidden="true">{l.toUpperCase()}</span>
                <span className="sr-only">{t(l)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
