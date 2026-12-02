import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // Danish is the primary launch language (spec section 10).
  locales: ["da", "en"],
  defaultLocale: "da",
  localePrefix: "always",
});

export type Locale = (typeof routing.locales)[number];
