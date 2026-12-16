import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";


export function generateMetadata({ params }: PageProps<"/[locale]/faq">) {
  return infoPageMetadata(params, "faq");
}

export default function Page({ params }: PageProps<"/[locale]/faq">) {
  return <InfoPage params={params} pageKey="faq" />;
}
