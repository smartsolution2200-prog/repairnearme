import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { getSiteSettings } from "@/lib/site-settings";
import { SITE } from "@/lib/site";
import Icon, { type IconName } from "@/components/site/Icon";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/contact">) {
  return infoPageMetadata(params, "contact");
}

export default async function Page({ params }: PageProps<"/[locale]/contact">) {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Pages.contact" });
  const settings = await getSiteSettings();
  const email = settings.support_email || SITE.contactEmail;
  const phone = settings.support_phone || SITE.company.phone;
  const c = SITE.company;
  const address = `${c.street}, ${c.postcode} ${c.city}`;
  const mapHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

  return (
    <InfoPage params={params} pageKey="contact">
      <div className="grid gap-4 sm:grid-cols-2">
        <HelpCard icon="chat" title={t("booking")} body={t("bookingBody")}>
          <Link href="/bookings" className="btn-primary self-start">{t("bookingCta")}</Link>
        </HelpCard>
        <HelpCard icon="user" title={t("support")} body={t("supportBody")}>
          <Link href="/support" className="btn-outline self-start">{t("supportCta")}</Link>
        </HelpCard>
      </div>

      <section aria-labelledby="company-heading" className="surface flex flex-col gap-4">
        <h2 id="company-heading" className="text-2xl font-bold tracking-tight">{t("company")}</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Row icon="building" label={t("address")}>
            <span className="block">{c.name}</span>
            <span className="block">{address}</span>
            <a href={mapHref} className="link text-sm" target="_blank" rel="noopener noreferrer">{t("map")}</a>
          </Row>
          <Row icon="phone" label={t("phone")}>
            <a href={`tel:+45${phone.replace(/[^\d]/g, "").slice(-8)}`} className="link">{phone}</a>
          </Row>
          <Row icon="chat" label={t("email")}>
            <a href={`mailto:${email}`} className="link break-all">{email}</a>
          </Row>
          <Row icon="tag" label={t("cvr")}>{c.cvr}</Row>
        </dl>
      </section>

      <HelpCard icon="store" title={t("shops")} body={t("shopsBody")}>
        <Link href="/become-partner" className="btn-outline self-start">{t("shopsCta")}</Link>
      </HelpCard>
    </InfoPage>
  );
}

function HelpCard({ icon, title, body, children }: {
  icon: IconName; title: string; body: string; children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border p-6">
      <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary-soft text-primary">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      <p className="leading-7 text-muted">{body}</p>
      {children}
    </section>
  );
}

function Row({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon name={icon} className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <div>
        <dt className="text-sm font-semibold text-ink">{label}</dt>
        <dd className="mt-1 leading-7 text-muted">{children}</dd>
      </div>
    </div>
  );
}
