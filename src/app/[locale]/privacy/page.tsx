import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/privacy">) {
  return infoPageMetadata(params, "privacy");
}

export default async function Page({ params }: PageProps<"/[locale]/privacy">) {
  return <InfoPage params={params} pageKey="privacy" />;
}
