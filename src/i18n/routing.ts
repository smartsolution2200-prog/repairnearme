import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // Danish is the primary launch language (spec section 10).
  locales: ["da", "en"],
  defaultLocale: "da",
  localePrefix: "always",
  // The pages name their own language versions (src/lib/seo.ts).
  alternateLinks: false,
});

export type Locale = (typeof routing.locales)[number];
