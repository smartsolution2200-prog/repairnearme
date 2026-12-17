import { getTranslations } from "next-intl/server";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";

export function generateMetadata({ params }: PageProps<"/[locale]/become-partner">) {
  return infoPageMetadata(params, "becomePartner");
}

export default async function Page({ params }: PageProps<"/[locale]/become-partner">) {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "TechnicianApply" });
  return (
    <InfoPage params={params} pageKey="becomePartner" ctaHref="/partner/apply">
      <aside className="flex flex-col gap-3 rounded-card border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">{t("partnerCard.heading")}</h2>
        <p className="leading-7 text-muted">{t("partnerCard.body")}</p>
        <Link href="/become-technician" className="btn btn-secondary self-start">{t("partnerCard.cta")}</Link>
      </aside>
    </InfoPage>
  );
}
