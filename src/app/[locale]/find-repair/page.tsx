import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/find-repair">) {
  return infoPageMetadata(params, "findRepair");
}

export default async function Page({ params }: PageProps<"/[locale]/find-repair">) {
  return <InfoPage params={params} pageKey="findRepair" />;
}
