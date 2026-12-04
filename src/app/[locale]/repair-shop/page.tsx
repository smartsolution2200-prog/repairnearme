import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getBrands, getCategories, getOffers, getPartnerProfile, getRatings, getReviews } from "@/lib/catalogue";
import Stars from "@/components/reviews/Stars";
import { formatKr } from "@/lib/partners/services";
import { WEEKDAYS } from "@/lib/partners/settings";
import Icon from "@/components/site/Icon";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CARD = "flex flex-col gap-3 rounded-card border border-border bg-card p-5";

export async function generateMetadata({ params }: PageProps<"/[locale]/repair-shop">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Shop" });
  return { title: t("title") };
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
  const raw = (await searchParams).id;
  const id = typeof raw === "string" ? raw.toLowerCase() : "";
  if (!UUID.test(id)) notFound();
  const t = await getTranslations({ locale, namespace: "Shop" });
  const ts = await getTranslations({ locale, namespace: "Search" });
  const tw = await getTranslations({ locale, namespace: "Partners.settings.weekdays" });

  const [profile, offers, categories, brands, ratings, reviews] = await Promise.all([
    getPartnerProfile(id),
    getOffers([id]),
    getCategories(locale),
    getBrands(locale),
    getRatings([id]),
    getReviews(id),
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
        <h1 className="flex items-center gap-3 hyphens-auto break-words text-3xl font-bold tracking-tight">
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
        {repairs.length && (profile.offersDropoff || profile.offersPickup || profile.offersHomeVisit) ? (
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
            <p className="text-sm text-muted">{t("paymentNotYet")}</p>
          </>
        ) : (
          <p>{t("notBookable")}</p>
        )}
      </section>
    </>
  );
}
