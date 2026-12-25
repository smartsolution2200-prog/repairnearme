import { getLocale, getTranslations } from "next-intl/server";
import { getSiteSettings } from "@/lib/site-settings";
import { SITE } from "@/lib/site";
import Icon from "./Icon";

// Contact details from the admin site settings, with the company defaults.
export async function ContactCard() {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: "Footer" });
  const settings = await getSiteSettings();
  const email = settings.support_email || SITE.contactEmail;
  const phone = settings.support_phone || SITE.company.phone;
  const item = "flex min-h-11 items-center gap-3 font-semibold text-ink hover:text-primary";
  return (
    <div className="grid gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-6 sm:grid-cols-2">
      <a href={`mailto:${email}`} className={item}>
        <Icon name="chat" className="h-5 w-5 text-primary" />
        {email}
      </a>
      <div>
        <a href={`tel:+45${phone.replace(/[^\d]/g, "").slice(-8)}`} className={item}>
          <Icon name="phone" className="h-5 w-5 text-primary" />
          {t("phone", { phone })}
        </a>
        <p className="pl-8 text-sm text-muted">{t("phoneHours", SITE.company.phoneHours)}</p>
      </div>
      <p className="flex items-start gap-3 text-muted sm:col-span-2">
        <Icon name="pin" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <span>
          {t("company", { name: SITE.company.name })}
          <br />
          {SITE.company.street}, {SITE.company.postcode} {SITE.company.city} · {t("cvr", { cvr: SITE.company.cvr })}
        </span>
      </p>
    </div>
  );
}
