import { Suspense } from "react";
import { partGrade, type PartGrade } from "@/lib/partners/part-grade";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { getBrands, getAllCategories, getModelImages, getOffers, getPartnerProfile, getPriceList, getRatings, getReviews, type PriceListRow } from "@/lib/catalogue";
import Image from "next/image";
import Stars from "@/components/reviews/Stars";
import { formatKr } from "@/lib/partners/services";
import { WEEKDAYS } from "@/lib/partners/settings";
import Icon from "@/components/site/Icon";
import { createPublicClient } from "@/lib/supabase/public";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CARD = "flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-5";

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/repair-shop">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Shop" });
  const raw = (await searchParams).id;
  const id = typeof raw === "string" ? raw.toLowerCase() : "";
  const shop = UUID.test(id) ? await getPartnerProfile(id) : null;
  if (!shop || shop === "missing") return { title: t("title"), robots: { index: false } };
  return { title: shop.name, description: t("metaDescription", { name: shop.name, city: shop.city ?? "" }), ...pageAddress(locale, `/repair-shop?id=${id}`) };
}

export default async function RepairShopPage({ params, searchParams }: PageProps<"/[locale]/repair-shop">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Shop" });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Shop locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Shop({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = sp.id;
  const id = typeof raw === "string" ? raw.toLowerCase() : "";
  const openModel = typeof sp.model === "string" ? sp.model.slice(0, 80) : null;
  const pickedBrand = typeof sp.brand === "string" ? sp.brand.slice(0, 60) : null;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations({ locale, namespace: "Shop" });
  const ts = await getTranslations({ locale, namespace: "Search" });
  const tw = await getTranslations({ locale, namespace: "Partners.settings.weekdays" });

  const [profile, offers, categories, brands, ratings, reviews, priceList, images, online] = await Promise.all([
    getPartnerProfile(id),
    getOffers([id]),
    getAllCategories(locale),
    getBrands(locale),
    getRatings([id]),
    getReviews(id),
    getPriceList(id, locale),
    getModelImages(),
    createPublicClient().rpc("shop_takes_online_payment", { p_partner_id: id }),
  ]);
  if (profile === "missing") notFound();
  const back = (
    <p>
      <Link href="/find-repair" className="text-sm font-semibold text-primary underline">
        {t("back")}
      </Link>
    </p>
  );
  if (!profile || !offers) {
    return (
      <>
        {back}
        <p role="alert" className="rounded-card border border-danger bg-danger-soft p-4 text-danger">
          {t("unavailable")}
        </p>
      </>
    );
  }

  const offer = offers.get(id);
  const categoryNames = new Map((categories ?? []).map((c) => [c.slug, c.name]));
  const brandNames = new Map((brands ?? []).map((b) => [b.slug, b.name]));
  const repairs = (offer?.categories ?? []).filter((s) => categoryNames.has(s));
  // Only device repairs are booked straight from the shop; other work starts with a request.
  const bookable = (categories ?? []).some((c) => c.deviceRepair && repairs.includes(c.slug));
  const brandList = (offer?.brands ?? []).map((b) => brandNames.get(b)).filter((b): b is string => !!b);
  const place = [profile.street, [profile.postcode, profile.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const hours = new Map(profile.hours.map((h) => [h.weekday, h]));
  const rating = ratings?.get(id);
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });

  return (
    <>
      {back}
      <header className="flex flex-col gap-2">
        <h1 className="flex items-center gap-3 hyphens-auto break-words page-title">
          <Icon name="store" className="h-7 w-7 shrink-0 text-primary" />
          {profile.name}
        </h1>
        {place ? <p className="text-muted">{place}</p> : null}
        {rating ? (
          <p className="flex items-center gap-2">
            <Stars value={rating.average} />
            <a href="#shop-reviews-heading" className="text-primary underline">
              {ts("rating", { average: rating.average.toLocaleString(locale === "da" ? "da-DK" : "en-GB"), count: rating.count })}
            </a>
          </p>
        ) : null}
        {profile.street ? null : <p className="text-sm text-muted">{t("addressAfterBooking")}</p>}
      </header>

      {profile.description ? <p className="whitespace-pre-line">{profile.description}</p> : null}

      <section aria-labelledby="shop-services-heading" className={CARD}>
        <h2 id="shop-services-heading" className="text-lg font-semibold">
          {ts("servicesLegend")}
        </h2>
        <ul className="flex flex-wrap gap-2 text-sm font-semibold">
          {profile.offersDropoff ? <li className="rounded-full bg-background px-3 py-1">{ts("services.dropoff")}</li> : null}
          {profile.offersPickup ? <li className="rounded-full bg-background px-3 py-1">{ts("services.pickup")}</li> : null}
          {profile.offersHomeVisit ? <li className="rounded-full bg-background px-3 py-1">{ts("services.homeVisit")}</li> : null}
        </ul>
        {(profile.offersPickup || profile.offersHomeVisit) && profile.serviceRadiusKm ? (
          <p className="text-sm text-muted">{t("radius", { km: profile.serviceRadiusKm })}</p>
        ) : null}
      </section>

      {/* The generic "from" prices only when the shop has no per-model price list. */}
      {priceList?.length ? null : (
        <section aria-labelledby="shop-repairs-heading" className={CARD}>
          <h2 id="shop-repairs-heading" className="text-lg font-semibold">
            {t("repairsHeading")}
          </h2>
          {repairs.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {repairs.map((slug) => {
                const ore = offer?.prices[slug];
                return (
                  <li key={slug} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                    <span>{categoryNames.get(slug)}</span>
                    <span className={ore == null ? "text-sm text-muted" : "font-semibold"}>
                      {ore == null ? ts("priceOnQuote") : ts("priceFrom", { price: formatKr(ore, locale) })}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted">{t("noRepairs")}</p>
          )}
          {repairs.length ? <p className="text-sm text-muted">{t("priceNote")}</p> : null}
        </section>
      )}

      {priceList?.length ? (
        <PriceList
          rows={priceList}
          partnerId={profile.id}
          openModel={openModel}
          pickedBrand={pickedBrand}
          categoryNames={categoryNames}
          images={images}
          locale={locale}
          t={t}
          bookable={profile.offersDropoff || profile.offersPickup || profile.offersHomeVisit}
        />
      ) : null}

      {brandList.length ? (
        <section aria-labelledby="shop-brands-heading" className={CARD}>
          <h2 id="shop-brands-heading" className="text-lg font-semibold">
            {t("brandsHeading")}
          </h2>
          <p>{brandList.join(", ")}</p>
        </section>
      ) : null}

      <section aria-labelledby="shop-hours-heading" className={CARD}>
        <h2 id="shop-hours-heading" className="text-lg font-semibold">
          {t("hoursHeading")}
        </h2>
        {profile.hours.length ? (
          <table className="w-full text-left">
            <caption className="sr-only">{t("hoursHeading")}</caption>
            <tbody>
              {WEEKDAYS.map((d) => {
                const h = hours.get(d);
                return (
                  <tr key={d} className="border-t border-border first:border-t-0">
                    <th scope="row" className="py-1.5 pr-4 font-normal">
                      {tw(String(d))}
                    </th>
                    <td className="py-1.5">
                      {!h ? t("hoursUnknown") : h.closed ? t("closed") : `${h.opensAt}–${h.closesAt}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="text-muted">{t("noHours")}</p>
        )}
      </section>

      <section aria-labelledby="shop-reviews-heading" className={CARD}>
        <h2 id="shop-reviews-heading" className="text-lg font-semibold">
          {t("reviewsHeading")}
        </h2>
        {reviews?.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {reviews.map((r, i) => (
              <li key={i} className="flex flex-col gap-1 py-3">
                <p className="flex flex-wrap items-center gap-x-3 text-sm">
                  <Stars value={r.rating} />
                  <span className="sr-only">{t("stars", { count: r.rating })}</span>
                  <span className="text-muted">{t("verifiedCustomer")} · {date.format(new Date(r.createdAt))}</span>
                </p>
                {r.comment ? <p className="whitespace-pre-line break-words">{r.comment}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{reviews ? t("noReviewsYet") : t("reviewsUnavailable")}</p>
        )}
        <p className="text-sm text-muted">{t("reviewsNote")}</p>
      </section>

      <section aria-labelledby="shop-book-heading" className={CARD}>
        <h2 id="shop-book-heading" className="text-lg font-semibold">
          {t("bookHeading")}
        </h2>
        {bookable && (profile.offersDropoff || profile.offersPickup || profile.offersHomeVisit) ? (
          <>
            <p>{t("bookIntro")}</p>
            <p>
              <Link
                href={{ pathname: "/book", query: { partner: profile.id } }}
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                {t("bookButton")}
              </Link>
            </p>
            <p className="text-sm text-muted">{t(online.data === true ? "paymentOnline" : "paymentNotYet")}</p>
          </>
        ) : repairs.length ? (
          <>
            <p>{t("requestIntro")}</p>
            <p><Link href={{ pathname: "/tasks", query: { category: repairs[0] } }} className="btn-primary">{t("requestButton")}</Link></p>
          </>
        ) : (
          <p>{t("notBookable")}</p>
        )}
      </section>
    </>
  );
}

type ModelGroup = { slug: string; name: string; rows: PriceListRow[] };
type BrandGroup = { slug: string; name: string; series: { name: string | null; models: ModelGroup[] }[] };

/** Rows (already sorted by brand and model) grouped as brand > series > model. */
function groupPriceList(rows: PriceListRow[]): BrandGroup[] {
  const brands: BrandGroup[] = [];
  for (const r of rows) {
    let b = brands.at(-1);
    if (!b || b.slug !== r.brand) brands.push((b = { slug: r.brand, name: r.brandName, series: [] }));
    let s = b.series.find((x) => x.name === r.series);
    if (!s) b.series.push((s = { name: r.series, models: [] }));
    let m = s.models.find((x) => x.slug === r.model);
    if (!m) s.models.push((m = { slug: r.model, name: r.modelName, rows: [] }));
    m.rows.push(r);
  }
  return brands;
}

function PriceList({
  rows,
  partnerId,
  openModel,
  pickedBrand,
  categoryNames,
  images,
  locale,
  t,
  bookable,
}: {
  rows: PriceListRow[];
  partnerId: string;
  openModel: string | null;
  /** Only this brand's models are shown, so the page stays light; links switch brand. */
  pickedBrand: string | null;
  categoryNames: Map<string, string>;
  /** Model pictures keyed "brand/model". */
  images: Map<string, string>;
  locale: Locale;
  t: Awaited<ReturnType<typeof getTranslations<"Shop">>>;
  bookable: boolean;
}) {
  const groups = groupPriceList(rows);
  const modelBrand = openModel ? rows.find((r) => r.model === openModel)?.brand : undefined;
  const b = groups.find((g) => g.slug === pickedBrand) ?? groups.find((g) => g.slug === modelBrand) ?? groups[0];
  return (
    <section aria-labelledby="shop-prices-heading" className={CARD}>
      <h2 id="shop-prices-heading" className="text-lg font-semibold">
        {t("priceListHeading")}
      </h2>
      <p className="text-sm text-muted">{t("priceListIntro")}</p>
      <p className="text-sm text-muted">{t("partsLegend")}</p>
      <p className="alert-info">{t("warrantyNote")}</p>
      {groups.length > 1 ? (
        <nav aria-label={t("priceListBrands")}>
          <ul className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <li key={g.slug}>
                <Link
                  href={{ pathname: "/repair-shop", query: { id: partnerId, brand: g.slug }, hash: "shop-prices-heading" }}
                  aria-current={g.slug === b.slug ? "page" : undefined}
                  scroll={false}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                    g.slug === b.slug ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground"
                  }`}
                >
                  {g.name} <span className="ml-1 font-normal opacity-80">({g.series.reduce((n, s) => n + s.models.length, 0)})</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <div className="rounded-xl border border-border bg-background">
          <div className="flex flex-col gap-3 px-4 pb-4">
            {b.series.map((s) => (
              <div key={s.name ?? "-"} className="flex flex-col gap-1">
                {s.name ? <h3 className="pt-2 text-sm font-semibold text-muted">{s.name}</h3> : null}
                {s.models.map((m) => (
                  <details key={m.slug} id={`model-${m.slug}`} open={m.slug === openModel} className="border-t border-border">
                    <summary className="min-h-11 cursor-pointer content-center">
                      {images.get(`${b.slug}/${m.slug}`) ? (
                        <Image src={images.get(`${b.slug}/${m.slug}`)!} alt="" width={40} height={40} unoptimized loading="lazy"
                          className="mr-2 inline-block size-10 rounded-md border border-border bg-card object-contain align-middle" />
                      ) : null}
                      {m.name}{" "}
                      <span className="text-sm text-muted">
                        {t("fromPrice", { price: formatKr(Math.min(...m.rows.map((r) => r.priceOre)), locale) })}
                      </span>
                    </summary>
                    <table className="mb-2 w-full text-left text-sm">
                      <caption className="sr-only">{t("priceListCaption", { model: m.name })}</caption>
                      <thead className="sr-only">
                        <tr>
                          <th scope="col">{t("colRepair")}</th>
                          <th scope="col">{t("colPrice")}</th>
                          {bookable ? <th scope="col">{t("bookShort")}</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {m.rows.map((r) => (
                          <tr key={`${r.category}-${r.variant}`} className="border-t border-border/60">
                            <th scope="row" className="py-1.5 pr-3 font-normal">
                              {categoryNames.get(r.category) ?? r.category}
                              {r.variant ? <PartLabel variant={r.variant} grade={partGrade(r.variant)} gradeLabel={(g) => t(`grade.${g}`)} /> : null}
                            </th>
                            <td className="py-1.5 text-right font-semibold whitespace-nowrap">{formatKr(r.priceOre, locale)}</td>
                            {bookable ? (
                              <td className="py-1.5 pl-3 text-right">
                                <Link
                                  href={{
                                    pathname: "/book",
                                    query: { partner: partnerId, model: m.slug, repair: r.category, variant: r.variant },
                                  }}
                                  className="inline-flex min-h-9 items-center font-semibold text-primary underline"
                                  aria-label={t("bookThis", { repair: categoryNames.get(r.category) ?? r.category, model: m.name })}
                                >
                                  {t("bookShort")}
                                </Link>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                ))}
              </div>
            ))}
          </div>
      </div>
    </section>
  );
}

/** The shop's own part name, with a quality tier badge only when the name is clear. */
function PartLabel({ variant, grade, gradeLabel }: { variant: string; grade: PartGrade | null; gradeLabel: (g: PartGrade) => string }) {
  const tone = grade === "premium" ? "badge-accent" : grade === "smart" ? "badge-info" : "badge-neutral";
  return (
    <span className="text-muted">
      {" · "}{variant}
      {grade ? <span className={`${tone} ml-2 align-middle`}>{gradeLabel(grade)}</span> : null}
    </span>
  );
}
