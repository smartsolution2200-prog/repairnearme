import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { FormMessage } from "@/components/auth/FormParts";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireArea } from "@/lib/auth/access";
import { areaPageMetadata, initAuthPage } from "@/lib/auth/page";

export function generateMetadata({ params }: PageProps<"/[locale]/partner">) {
  return areaPageMetadata(params, "partner");
}

export default async function PartnerPage({
  params,
  searchParams,
}: PageProps<"/[locale]/partner">) {
  const { locale } = await initAuthPage(params);
  const t = await getTranslations({ locale, namespace: "Areas" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">{t("partner.title")}</h1>
      <Suspense fallback={<p className="text-muted">{t("partner.loading")}</p>}>
        <PartnerDetails locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PartnerDetails({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Server-side check: visitors are sent to log in.
  const { access, allowed } = await requireArea("partner", locale);
  const t = await getTranslations({ locale, namespace: "Areas" });
  const ta = await getTranslations({ locale, namespace: "Partners.apply" });
  const ts = await getTranslations({ locale, namespace: "Partners.settings" });
  const tsv = await getTranslations({ locale, namespace: "Partners.services" });
  const applied = (await searchParams).applied === "1";
  const hasPending = access.partners.some((p) => p.role === "owner" && p.status === "pending");
  const applyLink = (
    <Link
      href="/partner/apply"
      className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
    >
      {ta("applyLink")}
    </Link>
  );

  if (!allowed) {
    return (
      <section
        aria-labelledby="partner-no-access-heading"
        className="rounded-card border border-border bg-card p-6"
      >
        <h2 id="partner-no-access-heading" className="text-lg font-semibold">
          {t("partner.noAccessTitle")}
        </h2>
        <p className="mt-2 text-muted">{t("partner.noAccessBody")}</p>
        <p className="mt-4">{applyLink}</p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {applied ? <FormMessage tone="success">{ta("sent")}</FormMessage> : null}
      <section
        aria-labelledby="partner-businesses-heading"
        className="rounded-card border border-border bg-card p-6"
      >
        <h2 id="partner-businesses-heading" className="text-lg font-semibold">
          {t("partner.businessesHeading")}
        </h2>
        <ul className="mt-4 flex flex-col gap-4">
          {access.partners.map((p) => (
            <li key={p.partnerId}>
              <p className="font-semibold">{p.displayName}</p>
              <dl className="mt-1 grid gap-1 sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted">{t("partner.yourRole")}</dt>
                <dd>{t(`partner.roles.${p.role}`)}</dd>
                <dt className="text-muted">{t("partner.status")}</dt>
                <dd>{t(`partner.statuses.${p.status}`)}</dd>
              </dl>
              <Link
                href={{ pathname: "/partner/settings", query: { id: p.partnerId } }}
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
              >
                {ts("link")}
              </Link>
              <Link
                href={{ pathname: "/partner/services", query: { id: p.partnerId } }}
                className="ml-4 mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline"
              >
                {tsv("link")}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-muted">{t("partner.comingSoon")}</p>
      {hasPending ? null : applyLink}
    </div>
  );
}
