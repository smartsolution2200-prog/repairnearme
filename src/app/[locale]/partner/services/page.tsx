import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { getBrands, getCategories } from "@/lib/catalogue";
import { oreToInput } from "@/lib/partners/services";
import ServicesForm from "@/components/partners/ServicesForm";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/partner/services">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.services" });
  return { title: t("title"), robots: { index: false } };
}

export default async function ServicesPage({
  params,
  searchParams,
}: PageProps<"/[locale]/partner/services">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.services" });
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Services locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Services({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).id;
  const partnerId = typeof raw === "string" ? raw : "";
  const result = await getUserAccess();
  if (!result) {
    return redirect({
      href: { pathname: "/login", query: { next: `/${locale}/partner/services?id=${partnerId}` } },
      locale,
    });
  }
  const membership = UUID.test(partnerId)
    ? result.access.partners.find((p) => p.partnerId === partnerId)
    : undefined;
  if (!membership) notFound();
  const canEdit = membership.role === "owner" || membership.role === "manager";

  const t = await getTranslations({ locale, namespace: "Partners.services" });
  const tm = await getTranslations({ locale, namespace: "Partners.modelPrices" });
  const supabase = await createClient();
  const [categories, brands, services, partnerBrands] = await Promise.all([
    getCategories(locale),
    getBrands(locale),
    supabase
      .from("partner_services")
      .select("active, price_from_ore, category:service_categories(slug)")
      .eq("partner_id", partnerId),
    supabase.from("partner_brands").select("brand:brands(slug)").eq("partner_id", partnerId),
  ]);

  const header = (
    <header className="flex flex-col gap-2">
      <p>
        <Link href="/partner" className="text-sm font-semibold text-primary underline">
          {t("back")}
        </Link>
      </p>
      <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
      <p className="text-muted">{membership.displayName}</p>
      <p>
        <Link
          href={{ pathname: "/partner/model-prices", query: { id: partnerId } }}
          className="inline-flex min-h-11 items-center font-semibold text-primary underline"
        >
          {tm("link")}
        </Link>
      </p>
    </header>
  );

  if (!categories || !brands || services.error || partnerBrands.error) {
    console.error("partner services load failed", services.error?.code, partnerBrands.error?.code);
    return (
      <>
        {header}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">
          {t("loadError")}
        </p>
      </>
    );
  }

  // Embedded rows come back as an object (to-one); be lenient about arrays.
  const slugOf = (v: unknown): string | null => {
    const o = (Array.isArray(v) ? v[0] : v) as { slug?: unknown } | null;
    return typeof o?.slug === "string" ? o.slug : null;
  };
  const offered: string[] = [];
  const prices: Record<string, string> = {};
  for (const row of services.data ?? []) {
    const slug = slugOf(row.category);
    if (!slug) continue;
    if (row.active) offered.push(slug);
    prices[slug] = oreToInput(row.price_from_ore as number | null, locale);
  }
  const chosenBrands = (partnerBrands.data ?? []).map((r) => slugOf(r.brand)).filter((s): s is string => !!s);

  return (
    <>
      {header}
      {!canEdit ? <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4">{t("readOnly")}</p> : null}
      {membership.status !== "approved" ? <p className="text-sm text-muted">{t("notPublicYet")}</p> : null}
      <ServicesForm
        partnerId={partnerId}
        canEdit={canEdit}
        categories={categories}
        brands={brands}
        offered={offered}
        prices={prices}
        chosenBrands={chosenBrands}
      />
    </>
  );
}
