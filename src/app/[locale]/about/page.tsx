import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { ContactCard } from "@/components/site/ContactCard";

export function generateMetadata({ params }: PageProps<"/[locale]/about">) {
  return infoPageMetadata(params, "about");
}

export default function Page({ params }: PageProps<"/[locale]/about">) {
  return (
    <InfoPage params={params} pageKey="about">
      <ContactCard />
    </InfoPage>
  );
}
