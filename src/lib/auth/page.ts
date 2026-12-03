import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { toLocale } from "./redirects";

/** Shared setup for the auth pages: locale + translated <title>, noindex. */
export async function authPageMetadata(
  params: Promise<{ locale: string }>,
  key: "login" | "signup" | "forgot" | "reset" | "account",
): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return { title: t(`${key}.title`), robots: { index: false } };
}

export async function initAuthPage(params: Promise<{ locale: string }>) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return {
    locale,
    t: await getTranslations({ locale, namespace: "Auth" }),
  };
}

/** Same as authPageMetadata, for the partner and admin areas. */
export async function areaPageMetadata(
  params: Promise<{ locale: string }>,
  key: "partner" | "admin",
): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Areas" });
  return { title: t(`${key}.title`), robots: { index: false } };
}
