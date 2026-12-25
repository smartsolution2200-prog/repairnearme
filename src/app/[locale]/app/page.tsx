import { getTranslations } from "next-intl/server";
import InstallApp from "@/components/app/InstallApp";
import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { toLocale } from "@/lib/auth/redirects";

export function generateMetadata({ params }: PageProps<"/[locale]/app">) {
  return infoPageMetadata(params, "app");
}

export default async function Page({ params }: PageProps<"/[locale]/app">) {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Pages.app" });
  return (
    <InfoPage params={params} pageKey="app">
      <InstallApp labels={{ install: t("install"), installed: t("installed"), guide: t("guide") }} />
    </InfoPage>
  );
}
