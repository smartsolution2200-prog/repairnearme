import { getTranslations } from "next-intl/server";
import { getSiteSettings } from "@/lib/site-settings";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { SITE } from "@/lib/site";
import { NAV_ITEMS } from "./nav";

const LEGAL = [
  { href: "/privacy", key: "privacy" },
  { href: "/cookies", key: "cookies" },
  { href: "/terms", key: "terms" },
] as const;

const linkClass = "inline-flex min-h-11 items-center text-sm text-muted hover:text-foreground hover:underline";

export default async function SiteFooter({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Footer" });
  const nav = await getTranslations({ locale, namespace: "Nav" });
  const settings = await getSiteSettings();
  const email = settings.support_email || SITE.contactEmail;
  return (
    <footer className="border-t border-border bg-card print:hidden">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <p className="text-lg font-bold">
            Repair<span className="text-secondary">NearMe</span>
          </p>
          <p className="mt-2 text-sm text-muted">{t("tagline")}</p>
          <p className="mt-2 text-sm text-muted">{t("role")}</p>
        </div>
        <nav aria-labelledby="footer-site-heading">
          <h2 id="footer-site-heading" className="text-sm font-semibold">{t("siteHeading")}</h2>
          <ul className="mt-2">
            {NAV_ITEMS.filter((i) => i.href !== "/").map(({ href, key }) => (
              <li key={key}>
                <Link href={href} className={linkClass}>{nav(key)}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-labelledby="footer-legal-heading">
          <h2 id="footer-legal-heading" className="text-sm font-semibold">{t("legalHeading")}</h2>
          <ul className="mt-2">
            {LEGAL.map(({ href, key }) => (
              <li key={key}>
                <Link href={href} className={linkClass}>{t(key)}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <h2 className="text-sm font-semibold">{t("contactHeading")}</h2>
          <p className="mt-2 text-sm text-muted">{t("city")}</p>
          <a href={`mailto:${email}`} className={linkClass}>
            {email}
          </a>
          {settings.support_phone ? (
            <a href={`tel:${settings.support_phone.replace(/[^+\d]/g, "")}`} className={`${linkClass} block`}>
              {settings.support_phone}
            </a>
          ) : null}
        </div>
      </div>
      <p className="mx-auto w-full max-w-6xl px-4 pb-8 text-xs text-muted sm:px-6">
        {t("copyright")}
      </p>
    </footer>
  );
}
