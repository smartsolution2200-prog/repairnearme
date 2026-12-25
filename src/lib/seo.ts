import type { Metadata } from "next";
import { type Locale, routing } from "@/i18n/routing";

/**
 * Tells search engines which address is the real one for a page (the site also
 * answers on other addresses and with filters) and where its other language is.
 * `path` starts with "/" and has no language; the home page is "".
 */
export function pageAddress(locale: Locale, path: string): Pick<Metadata, "alternates"> {
  return {
    alternates: {
      canonical: `/${locale}${path}`,
      languages: {
        ...Object.fromEntries(routing.locales.map((l) => [l, `/${l}${path}`])),
        "x-default": `/${routing.defaultLocale}${path}`,
      },
    },
  };
}

/** Data for search engines as a script text; "<" is escaped so no text can end the script. */
export function structuredData(data: Record<string, unknown>): string {
  return JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c");
}
