import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/business">) {
  return infoPageMetadata(params, "business");
}

export default async function Page({ params }: PageProps<"/[locale]/business">) {
  return <InfoPage params={params} pageKey="business" ctaHref="/company" />;
}
