import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/become-partner">) {
  return infoPageMetadata(params, "becomePartner");
}

export default async function Page({ params }: PageProps<"/[locale]/become-partner">) {
  return <InfoPage params={params} pageKey="becomePartner" ctaHref="/partner/apply" />;
}
