import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getCategories, getModelOffers, getModels, getPartnerProfile } from "@/lib/catalogue";
import { formatKr } from "@/lib/partners/services";
import { readCart } from "@/lib/jobs/cart";
import { checkoutCart, removeCartItem } from "@/lib/jobs/actions";

const ERRORS = ["badCode", "fixFields", "notAvailable", "paused", "generic"] as const;

export async function generateMetadata({ params }: PageProps<"/[locale]/cart">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Cart" });
  return { title: t("title"), robots: { index: false } };
}

export default async function CartPage({ params, searchParams }: PageProps<"/[locale]/cart">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={null}>
        <Cart locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Cart({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "Cart" });
  const tj = await getTranslations({ locale, namespace: "Jobs" });
  const sp = await searchParams;
  const error = ERRORS.find((e) => e === sp.error);
  const [cart, categories, models] = await Promise.all([readCart(), getCategories(locale), getModels()]);
  const items = await Promise.all(cart.map(async (item) => {
    const profile = await getPartnerProfile(item.partnerId);
    const model = item.values.modelSlug ? models?.find((m) => m.slug === item.values.modelSlug) : undefined;
    const price = model
      ? (await getModelOffers([item.partnerId], model.id))?.get(item.partnerId)
          ?.find((p) => p.category === item.values.category && p.variant === item.values.variant)?.priceOre ?? null
      : null;
    return {
      shop: profile && profile !== "missing" ? profile.name : "",
      device: model?.name ?? [item.values.brand, item.values.deviceModel].filter(Boolean).join(" "),
      repair: categories?.find((c) => c.slug === item.values.category)?.name ?? item.values.category,
      variant: item.values.variant,
      problem: item.values.problem,
      service: item.values.serviceType,
      price,
    };
  }));
  const total = items.reduce((sum, i) => sum + (i.price ?? 0), 0);
  const unpriced = items.some((i) => i.price == null);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
      {error ? <p role="alert" className="rounded-card bg-danger-soft p-4 font-semibold text-danger">{t(`errors.${error}`)}</p> : null}
      {items.length ? (
        <>
          <ul className="flex flex-col gap-3">
            {items.map((i, index) => (
              <li key={index} className="flex flex-wrap items-start justify-between gap-3 rounded-card border border-border bg-card p-4">
                <div className="min-w-0">
                  <p className="font-semibold">{i.device || i.repair}</p>
                  <p className="text-sm">{i.repair}{i.variant ? ` · ${i.variant}` : ""} · {tj(`serviceTypes.${i.service}`)}</p>
                  <p className="text-sm text-muted">{i.shop}</p>
                  <p className="mt-1 line-clamp-2 break-words text-sm text-muted">{i.problem}</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <p className="font-bold">{i.price != null ? formatKr(i.price, locale) : tj("priceOnQuoteShort")}</p>
                  <form action={removeCartItem}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="index" value={index} />
                    <button type="submit" className="min-h-11 text-sm font-semibold text-danger underline">{t("remove")}</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-1 rounded-card border border-border p-4">
            <p className="flex justify-between text-lg font-bold"><span>{t("total")}</span><span>{formatKr(total, locale)}</span></p>
            {unpriced ? <p className="text-sm text-muted">{t("plusQuotes")}</p> : null}
          </div>
          <form action={checkoutCart} className="flex flex-col gap-4 rounded-card border border-border p-4">
            <input type="hidden" name="locale" value={locale} />
            <div className="flex flex-col gap-1">
              <label htmlFor="discountCode" className="text-sm font-semibold">{t("discountCode")}</label>
              <input id="discountCode" name="discountCode" maxLength={30} autoComplete="off"
                className="min-h-11 rounded-lg border border-border bg-background px-3 uppercase" />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold">{t("payment")}</legend>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="payment" value="pay_at_shop" defaultChecked /> {t("payAtShop")}</label>
              <p className="text-sm text-muted">{t("mobilePaySoon")}</p>
            </fieldset>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover">
              {t("checkout")}
            </button>
          </form>
        </>
      ) : (
        <p className="rounded-card border border-dashed border-border p-6 text-center text-muted">
          {t("empty")} <Link href="/find-repair" className="font-semibold text-primary underline">{t("findRepair")}</Link>
        </p>
      )}
    </>
  );
}
