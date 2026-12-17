import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatModelPriceLines } from "@/lib/partners/model-prices";
import ModelPricesForm from "@/components/partners/ModelPricesForm";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata({ params }: PageProps<"/[locale]/partner/model-prices">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Partners.modelPrices" });
  return { title: t("title"), robots: { index: false } };
}

export default async function ModelPricesPage({ params, searchParams }: PageProps<"/[locale]/partner/model-prices">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Partners.modelPrices" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <ModelPrices locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ModelPrices({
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
      href: { pathname: "/login", query: { next: `/${locale}/partner/model-prices?id=${partnerId}` } },
      locale,
    });
  }
  const membership = UUID.test(partnerId) ? result.access.partners.find((p) => p.partnerId === partnerId) : undefined;
  if (!membership) notFound();
  const canEdit = membership.role === "owner" || membership.role === "manager";
  const t = await getTranslations({ locale, namespace: "Partners.modelPrices" });

  const supabase = await createClient();
  // The API returns at most 1,000 rows per request. Read every page (in key order), because
  // saving this list switches off any price that is missing from it.
  const PAGE = 1000;
  const data: Record<string, unknown>[] = [];
  let error: { code?: string } | null = null;
  for (let from = 0; from < 20000; from += PAGE) {
    const res = await supabase
      .from("partner_model_prices")
      .select("variant, price_ore, model:device_models(name, sort_order, brand:brands(sort_order)), category:service_categories(name_da, name_en, sort_order)")
      .eq("partner_id", partnerId)
      .eq("active", true)
      .order("model_id")
      .order("category_id")
      .order("variant")
      .range(from, from + PAGE - 1);
    if (res.error) {
      error = res.error;
      break;
    }
    data.push(...(res.data as Record<string, unknown>[]));
    if (res.data.length < PAGE) break;
  }

  const header = (
    <header className="flex flex-col gap-2">
      <p>
        <Link href={{ pathname: "/partner/services", query: { id: partnerId } }} className="text-sm font-semibold text-primary underline">
          {t("back")}
        </Link>
      </p>
      <h1 className="hyphens-auto break-words page-title">{t("title")}</h1>
      <p className="text-muted">{membership.displayName}</p>
    </header>
  );
  if (error) {
    console.error("model prices load failed", error.code);
    return (
      <>
        {header}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">{t("loadError")}</p>
      </>
    );
  }

  type Emb = { name?: string; sort_order?: number; name_da?: string; name_en?: string; brand?: unknown };
  const one = (v: unknown): Emb => ((Array.isArray(v) ? v[0] : v) ?? {}) as Emb;
  const rows = (data ?? [])
    .map((r) => {
      const m = one(r.model);
      const c = one(r.category);
      return {
        modelName: m.name ?? "",
        categoryName: (locale === "da" ? c.name_da : c.name_en) ?? "",
        variant: (r.variant as string) ?? "",
        priceOre: r.price_ore as number,
        order: [one(m.brand).sort_order ?? 0, m.sort_order ?? 0, c.sort_order ?? 0, r.price_ore as number],
      };
    })
    .sort((a, b) => a.order.reduce((d, x, i) => d || x - b.order[i], 0));

  return (
    <>
      {header}
      <p>{t("intro", { count: rows.length })}</p>
      {!canEdit ? <p className="rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4">{t("readOnly")}</p> : null}
      {membership.status !== "approved" ? <p className="text-sm text-muted">{t("notPublicYet")}</p> : null}
      <ModelPricesForm partnerId={partnerId} canEdit={canEdit} initialText={formatModelPriceLines(rows)} />
    </>
  );
}
