import { getTranslations } from "next-intl/server";
import { getSiteSettings, isPartsShopPublished } from "@/lib/site-settings";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { SITE } from "@/lib/site";
import { NAV_ITEMS } from "./nav";
import Icon from "./Icon";

const LEGAL = [
  { href: "/privacy", key: "privacy" },
  { href: "/cookies", key: "cookies" },
  { href: "/terms", key: "terms" },
] as const;

const HELP = [
  { href: "/faq", key: "faq" },
  { href: "/about", key: "about" },
  { href: "/support", key: "support" },
] as const;

const linkClass = "inline-flex min-h-11 items-center text-sm text-white/80 hover:text-white hover:underline";

export default async function SiteFooter({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Footer" });
  const nav = await getTranslations({ locale, namespace: "Nav" });
  const settings = await getSiteSettings();
  const email = settings.support_email || SITE.contactEmail;
  const phone = settings.support_phone || SITE.company.phone;
  const partsPublished = await isPartsShopPublished();
  return (
    <footer className="mt-8 bg-ink text-white print:hidden">
      <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-5">
        <div>
          <p className="flex items-center gap-2 font-display text-lg font-bold">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
              <Icon name="wrench" className="h-5 w-5" />
            </span>
            <span>Repair<span className="text-[#a9b8ff]">NearMe</span></span>
          </p>
          <p className="mt-2 text-sm text-white/80">{t("tagline")}</p>
          <p className="mt-2 text-sm text-white/80">{t("role")}</p>
        </div>
        <nav aria-labelledby="footer-site-heading">
          <h2 id="footer-site-heading" className="text-sm font-semibold text-white">{t("siteHeading")}</h2>
          <ul className="mt-2">
            {NAV_ITEMS.map(({ href, key }) => (
              <li key={key}>
                <Link href={href} className={linkClass}>{nav(key)}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-labelledby="footer-help-heading">
          <h2 id="footer-help-heading" className="text-sm font-semibold text-white">{t("helpHeading")}</h2>
          <ul className="mt-2">
            {HELP.map(({ href, key }) => (
              <li key={key}>
                <Link href={href} className={linkClass}>{t(key)}</Link>
              </li>
            ))}
            {partsPublished ? (
              <li>
                <Link href="/parts" className={linkClass}>{t("parts")}</Link>
              </li>
            ) : null}
          </ul>
        </nav>
        <nav aria-labelledby="footer-legal-heading">
          <h2 id="footer-legal-heading" className="text-sm font-semibold text-white">{t("legalHeading")}</h2>
          <ul className="mt-2">
            {LEGAL.map(({ href, key }) => (
              <li key={key}>
                <Link href={href} className={linkClass}>{t(key)}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <h2 className="text-sm font-semibold text-white">{t("contactHeading")}</h2>
          <address className="mt-2 text-sm not-italic leading-6 text-white/80">
            {t("company", { name: SITE.company.name })}
            <br />
            {SITE.company.street}, {SITE.company.postcode} {SITE.company.city}
            <br />
            {t("cvr", { cvr: SITE.company.cvr })}
          </address>
          <a href={`mailto:${email}`} className={`${linkClass} block`}>
            {email}
          </a>
          <a href={`tel:+45${phone.replace(/[^\d]/g, "").slice(-8)}`} className={`${linkClass} block`}>
            {t("phone", { phone })}
          </a>
        </div>
      </div>
      <p className="mx-auto w-full max-w-7xl px-4 pb-8 text-xs text-white/70 sm:px-6">
        {t("copyright")}
      </p>
    </footer>
  );
}
