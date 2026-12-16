import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/about">) {
  return infoPageMetadata(params, "about");
}

export default async function Page({ params }: PageProps<"/[locale]/about">) {
  return <InfoPage params={params} pageKey="about" />;
}
