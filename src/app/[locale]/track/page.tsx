import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";

export function generateMetadata({ params }: PageProps<"/[locale]/track">) {
  return infoPageMetadata(params, "track");
}

export default async function Page({ params }: PageProps<"/[locale]/track">) {
  return <InfoPage params={params} pageKey="track" ctaHref="/bookings" />;
}
