import { InfoPage, infoPageMetadata } from "@/components/site/InfoPage";
import { toLocale } from "@/lib/auth/redirects";
import { HowItWorksSteps, TaskSteps } from "@/components/site/HowItWorksSteps";
import { ServiceOptions } from "@/components/site/ServiceOptions";

export function generateMetadata({ params }: PageProps<"/[locale]/how-it-works">) {
  return infoPageMetadata(params, "howItWorks");
}

export default async function Page({ params }: PageProps<"/[locale]/how-it-works">) {
  const locale = toLocale((await params).locale);
  return (
    <InfoPage params={params} pageKey="howItWorks">
      <HowItWorksSteps locale={locale} />
      <TaskSteps locale={locale} />
      <ServiceOptions locale={locale} />
    </InfoPage>
  );
}
