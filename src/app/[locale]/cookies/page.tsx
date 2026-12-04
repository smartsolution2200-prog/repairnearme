import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/cookies">) {
  return infoPageMetadata(params, "cookies");
}

export default async function Page({ params }: PageProps<"/[locale]/cookies">) {
  return <InfoPage params={params} pageKey="cookies" />;
}
