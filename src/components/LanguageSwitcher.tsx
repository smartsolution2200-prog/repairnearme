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
      <ul className="flex items-center gap-1 text-sm">
        {routing.locales.map((l) => {
          const active = l === locale;
          return (
            <li key={l}>
              <Link
                href={pathname}
                locale={l}
                lang={l}
                hrefLang={l}
                aria-current={active ? "true" : undefined}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-full bg-primary px-4 font-semibold text-primary-foreground"
                    : "inline-flex min-h-11 items-center rounded-full px-4 font-medium text-foreground hover:bg-card"
                }
              >
                {t(l)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
