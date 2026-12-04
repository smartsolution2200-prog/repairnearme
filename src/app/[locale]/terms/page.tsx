import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/terms">) {
  return infoPageMetadata(params, "terms");
}

export default async function Page({ params }: PageProps<"/[locale]/terms">) {
  return <InfoPage params={params} pageKey="terms" />;
}
