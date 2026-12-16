import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { FaqList } from "@/components/site/Faq";

export function generateMetadata({ params }: PageProps<"/[locale]/faq">) {
  return infoPageMetadata(params, "faq");
}

export default async function Page({ params }: PageProps<"/[locale]/faq">) {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Pages.faq" });
  return (
    <InfoPage params={params} pageKey="faq">
      <FaqList locale={locale} />
      <p>
        <Link href="/contact" className="btn-outline">{t("contactCta")}</Link>
      </p>
    </InfoPage>
  );
}
