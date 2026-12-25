import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { getMainCategories } from "@/lib/catalogue";
import { SITE } from "@/lib/site";
import ApplicationForm from "@/components/partners/ApplicationForm";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/partner/apply">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.apply" });
  return { title: t("title"), robots: { index: false } };
}

export default async function ApplyPage({ params }: PageProps<"/[locale]/partner/apply">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.apply" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-muted">{t("intro")}</p>
      </header>
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Gate locale={locale} />
      </Suspense>
    </div>
  );
}

async function Gate({ locale }: { locale: Locale }) {
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/partner/apply` } },
      locale,
    });
  }
  const t = await getTranslations({ locale, namespace: "Partners.apply" });
  const pending = result.access.partners.find((p) => p.status === "pending" && p.role === "owner");
  if (pending) {
    return (
      <div className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-6">
        <p>{t("alreadyPending", { name: pending.displayName })}</p>
        <Link href="/partner" className="self-start font-semibold text-primary underline">
          {t("toPartnerArea")}
        </Link>
      </div>
    );
  }
  const groups = (await getMainCategories(locale)) ?? [];
  return (
    <ApplicationForm radii={SITE.partnerServiceRadiiKm}
      groups={groups.map((g) => ({ slug: g.slug, name: g.name, subs: g.subs.map(({ slug, name }) => ({ slug, name })) }))} />
  );
}
