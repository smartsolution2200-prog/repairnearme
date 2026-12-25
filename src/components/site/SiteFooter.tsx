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
  { href: "/photo-credits", key: "photoCredits" },
] as const;

const HELP = [
  { href: "/app", key: "app" },
  { href: "/faq", key: "faq" },
  { href: "/about", key: "about" },
  { href: "/support", key: "support" },
  { href: "/become-technician", key: "becomeTechnician" },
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
    <footer className="mt-16 bg-ink text-white print:hidden">
      <div className="mx-auto grid w-full max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-5">
        <div>
          <p className="flex items-center gap-2 font-display text-lg font-bold">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
              <Icon name="wrench" className="h-5 w-5" />
            </span>
            <span>Repair<span className="text-[#ff8db3]">NearMe</span></span>
          </p>
          <p className="mt-2 text-sm text-white/80">{t("tagline")}</p>
          <p className="mt-2 text-sm text-white/80">{t("role")}</p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-white">
            <Icon name="card" className="h-4 w-4" />
            {t("mobilepay")}
          </p>
        </div>
        <nav aria-labelledby="footer-site-heading">
          <h2 id="footer-site-heading" className="text-sm font-semibold text-white">{t("siteHeading")}</h2>
          <ul className="mt-2">
            <li><Link href="/repairs" className={linkClass}>{nav("allRepairs")}</Link></li>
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
            <span className="font-semibold text-white">{t("shop")}</span>
            <br />
            {t("company", { name: SITE.company.name })}
            <br />
            {SITE.company.street}, {SITE.company.postcode} {SITE.company.city}
            <br />
            {t("cvr", { cvr: SITE.company.cvr })}
          </address>
          <div>
            <a href={`mailto:${email}`} className={linkClass}>
              {email}
            </a>
          </div>
          <div>
            <a href={`tel:+45${phone.replace(/[^\d]/g, "").slice(-8)}`} className={linkClass}>
              {t("phone", { phone })}
            </a>
          </div>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 border-t border-white/15 px-4 py-6 text-xs text-white/70 sm:flex-row sm:justify-between sm:px-6">
        <p>{t("copyright")}</p>
        <p>{t("cvr", { cvr: SITE.company.cvr })} · {SITE.company.city}</p>
      </div>
    </footer>
  );
}
