import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { siteBaseUrl } from "@/lib/site";

// Public pages only. Account, partner, admin and booking pages are left out.
const PAGES = [
  "", "/devices", "/find-repair", "/tasks", "/how-it-works", "/business", "/become-partner", "/become-technician", "/track",
  "/faq", "/about", "/privacy", "/cookies", "/terms",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteBaseUrl();
  return PAGES.flatMap((path) =>
    routing.locales.map((locale) => ({
      url: `${base}/${locale}${path}`,
      changeFrequency: path === "" || path === "/find-repair" ? ("daily" as const) : ("monthly" as const),
      priority: path === "" ? 1 : 0.6,
      alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, `${base}/${l}${path}`])) },
    })),
  );
}
