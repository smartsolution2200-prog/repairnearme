import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { getMainCategories, searchPartners } from "@/lib/catalogue";
import { getIndexableCategories } from "@/lib/parts/search-pages";
import { isPartsShopPublished } from "@/lib/site-settings";
import { SITE, siteBaseUrl } from "@/lib/site";

// Public pages only. Account, partner, admin and booking pages are left out.
const PAGES = [
  "", "/repairs", "/devices", "/find-repair", "/tasks", "/tasks/open", "/how-it-works", "/business", "/become-partner", "/become-technician", "/track",
  "/faq", "/about", "/app", "/privacy", "/cookies", "/terms", "/photo-credits",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteBaseUrl();
  // The category pages follow the database; without it the fixed pages are still listed.
  const mains = (await getMainCategories(routing.defaultLocale)) ?? [];
  const repairs = mains.flatMap((m) => [`/repairs/${m.slug}`, ...m.subs.map((c) => `/repairs/${m.slug}/${c.slug}`)]);
  // Approved shops in the whole country (the widest distance covers it).
  const shops = (await searchPartners(SITE.launchCity.lat, SITE.launchCity.lng, Math.max(...SITE.partnerServiceRadiiKm))) ?? [];
  // The webshop and its brands and models, once the shop is open.
  const parts = (await isPartsShopPublished()) ? ["/parts", ...((await getIndexableCategories()) ?? []).map((id) => `/parts?cat=${id}`)] : [];
  return [...PAGES, ...repairs, ...parts, ...shops.map((p) => `/repair-shop?id=${p.id}`)].flatMap((path) =>
    routing.locales.map((locale) => ({
      url: `${base}/${locale}${path}`,
      changeFrequency: path === "" || path === "/find-repair" ? ("daily" as const) : ("monthly" as const),
      priority: path === "" ? 1 : path.startsWith("/repairs") ? 0.8 : 0.6,
      alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, `${base}/${l}${path}`])) },
    })),
  );
}
