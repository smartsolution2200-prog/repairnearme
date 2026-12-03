import { routing, type Locale } from "@/i18n/routing";

/** Returns the locale if it is supported, otherwise the default locale. */
export function toLocale(value: unknown): Locale {
  return routing.locales.includes(value as Locale)
    ? (value as Locale)
    : routing.defaultLocale;
}

/**
 * Accepts only a same-site path such as "/da/account". Anything else
 * (full URLs, "//evil.com", "/\\evil.com", missing locale) falls back, so
 * a crafted link can never send a user to another website after login.
 */
export function safeNextPath(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) return fallback;
  const firstSegment = value.split(/[/?#]/)[1];
  if (!routing.locales.includes(firstSegment as Locale)) return fallback;
  return value;
}

/** The locale at the start of a safe path, e.g. "/en/account" -> "en". */
export function localeFromPath(path: string): Locale {
  return toLocale(path.split(/[/?#]/)[1]);
}
