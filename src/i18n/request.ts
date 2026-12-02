import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;

  return {
    locale,
    // Spec section 17: appointment times in Europe/Copenhagen.
    timeZone: "Europe/Copenhagen",
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
