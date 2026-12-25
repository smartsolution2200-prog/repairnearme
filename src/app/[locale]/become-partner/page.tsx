import { getTranslations } from "next-intl/server";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { Link } from "@/i18n/navigation";
import { getCommissionPercent } from "@/lib/catalogue";
import { toLocale } from "@/lib/auth/redirects";

export function generateMetadata({ params }: PageProps<"/[locale]/become-partner">) {
  return infoPageMetadata(params, "becomePartner");
}

export default async function Page({ params }: PageProps<"/[locale]/become-partner">) {
  const locale = toLocale((await params).locale);
  const [t, tr, percent] = await Promise.all([
    getTranslations({ locale, namespace: "TechnicianApply" }),
    getTranslations({ locale, namespace: "Repairs" }),
    getCommissionPercent(),
  ]);
  return (
    <InfoPage params={params} pageKey="becomePartner" ctaHref="/partner/apply">
      <section aria-labelledby="join-price" className="surface flex flex-col gap-3">
        <h2 id="join-price" className="flex flex-wrap items-center gap-2 text-lg font-semibold">{tr("price.heading")} <span className="badge-success">{tr("price.free")}</span></h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 leading-7 text-muted">
          <li>{tr("price.signup")}</li>
          <li>{tr("price.requests")}</li>
          <li>{percent === null ? tr("price.commissionUnknown") : tr("price.commission", { percent: percent.toLocaleString(locale === "da" ? "da-DK" : "en-GB") })}</li>
        </ul>
      </section>
      <aside className="flex flex-col gap-3 rounded-card border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">{t("partnerCard.heading")}</h2>
        <p className="leading-7 text-muted">{t("partnerCard.body")}</p>
        <Link href="/become-technician" className="btn btn-secondary self-start">{t("partnerCard.cta")}</Link>
      </aside>
    </InfoPage>
  );
}
