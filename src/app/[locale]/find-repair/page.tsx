import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import {
  getBrands,
  getMainCategories,
  getModelOffers,
  getModels,
  getOffers,
  getRatings,
  searchPartners,
  type CatalogueItem,
  type MainCategory,
  type CatalogueModel,
  type PublicPartner,
  type Rating,
} from "@/lib/catalogue";
import Stars from "@/components/reviews/Stars";
import { CATEGORY_KEYWORDS, formatKr, matchesOffer, startingPrice, type Offer } from "@/lib/partners/services";
import { findModel, parseDeviceQuery, summariseModelPrices, type ModelPrice } from "@/lib/search/device";
import { geocode } from "@/lib/search/geocode";
import {
  matchesServices,
  parseSearchParams,
  SERVICE_FILTERS,
  type SearchParams,
} from "@/lib/search/params";
import { SITE } from "@/lib/site";
import Icon from "@/components/site/Icon";
import LocateButton from "@/components/search/LocateButton";
import ShopMap from "@/components/search/ShopMap";

type Raw = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/find-repair">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Search" });
  return { title: t("title"), description: t("intro"), ...pageAddress(locale, "/find-repair") };
}

export default async function FindRepairPage({
  params,
  searchParams,
}: PageProps<"/[locale]/find-repair">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Search" });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-lg text-muted">{t("intro")}</p>
      </header>
      {/* The query string is request data, so the form and results stream in. */}
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Search locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Search({ locale, searchParams }: { locale: Locale; searchParams: Promise<Raw> }) {
  const raw = await searchParams;
  const s = parseSearchParams(raw, SITE.searchRadiiKm);
  const t = await getTranslations({ locale, namespace: "Search" });
  const [mains, brands, models] = await Promise.all([getMainCategories(locale), getBrands(locale), getModels()]);
  const keep: Record<string, string | string[]> = { radius: String(s.radiusKm) };
  if (s.services.length) keep.service = s.services;
  if (s.category) keep.category = s.category;
  if (s.brand) keep.brand = s.brand;
  if (s.device) keep.device = s.device;

  return (
    <>
      <form
        action={`/${locale}/find-repair`}
        method="get"
        role="search"
        aria-label={t("formLabel")}
        className="flex flex-col gap-4 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-4 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor="search-q" className="text-sm font-semibold">
              {t("inputLabel")}
            </label>
            <input
              id="search-q"
              name="q"
              type="text"
              defaultValue={s.q ?? ""}
              autoComplete="street-address"
              placeholder={t("inputPlaceholder")}
              maxLength={200}
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-base"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="search-radius" className="text-sm font-semibold">
              {t("radiusLabel")}
            </label>
            <select
              id="search-radius"
              name="radius"
              defaultValue={String(s.radiusKm)}
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-base"
            >
              {[...SITE.searchRadiiKm].sort((a, b) => a - b).map((r) => (
                <option key={r} value={r}>
                  {t("radiusOption", { km: r })}
                </option>
              ))}
            </select>
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">{t("servicesLegend")}</legend>
          <div className="flex flex-wrap gap-2">
            {SERVICE_FILTERS.map((f) => (
              <label
                key={f}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-4 text-sm has-[:checked]:border-primary has-[:checked]:text-primary"
              >
                <input
                  type="checkbox"
                  name="service"
                  value={f}
                  defaultChecked={s.services.includes(f)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                {t(`services.${f}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="search-device" className="text-sm font-semibold">
              {t("deviceLabel")}
            </label>
            <input
              id="search-device"
              name="device"
              type="text"
              list={models?.length ? "search-device-models" : undefined}
              defaultValue={s.device ?? ""}
              autoComplete="off"
              placeholder={t("devicePlaceholder")}
              maxLength={80}
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-base"
            />
            {models?.length ? (
              <datalist id="search-device-models">
                {models.map((m) => (
                  <option key={m.id} value={m.name} />
                ))}
              </datalist>
            ) : null}
          </div>
          <CatalogueSelect id="search-category" name="category" label={t("categoryLabel")} all={t("allCategories")} groups={mains} allIn={(name) => t("allIn", { name })} items={mains ? [] : null} value={s.category} />
          <CatalogueSelect id="search-brand" name="brand" label={t("brandLabel")} all={t("allBrands")} items={brands} value={s.brand} />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            <Icon name="search" className="h-5 w-5" />
            {t("submit")}
          </button>
          <LocateButton keep={keep} />
        </div>
      </form>
      <Results locale={locale} s={s} models={models ?? []} mains={mains ?? []} />
    </>
  );
}

async function Results({
  locale,
  s: given,
  models,
  mains,
}: {
  locale: Locale;
  s: SearchParams;
  models: CatalogueModel[];
  mains: MainCategory[];
}) {
  const t = await getTranslations({ locale, namespace: "Search" });
  // A model or repair can be typed in the device field or in the main box
  // ("iPhone 11 screen 2200"); the rest of the main box is the place.
  const s = { ...given };
  const categories = mains.flatMap((m) => m.subs);
  let model = s.device ? findModel(s.device, models) : null;
  if (s.q && !s.point) {
    // Whole trades first ("plumber"), then the single repairs ("leaking tap").
    const all = [...mains, ...categories];
    const words = Object.fromEntries(all.map((c) => [c.slug, [c.name, ...c.keywords, ...(CATEGORY_KEYWORDS[c.slug] ?? [])]]));
    const parsed = parseDeviceQuery(s.q, models, all.map((c) => c.slug), words);
    if (parsed.model || parsed.category) {
      model ??= parsed.model;
      s.category ??= parsed.category;
      s.q = parsed.place;
    }
  }
  if (model) s.brand ??= model.brand;
  // The category can be a single repair or a whole main category.
  const wanted = mains.find((m) => m.slug === s.category);
  const slugs = wanted ? wanted.subs.map((c) => c.slug) : s.category ? [s.category] : [];
  const single = wanted ? null : s.category;
  const device = !s.category || (wanted ? wanted.formKind === "device" : categories.some((c) => c.slug === s.category && c.deviceRepair));
  const post = (
    <aside className="surface-muted flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p><span className="font-semibold">{t("postHeading")}</span> {t("postBody")}</p>
      <Link href={{ pathname: "/tasks", query: wanted ? { main: wanted.slug } : s.category ? { category: s.category } : {} }} className="btn-primary shrink-0">{t("postCta")}</Link>
    </aside>
  );
  const unknownDevice = s.device && !model ? s.device : null;
  const note = (text: string) => (
    <p role="status" className="rounded-card border border-border p-4 text-muted">
      {text}
    </p>
  );

  // Where to search from: the user's position, or the looked-up address.
  let origin: { lat: number; lng: number; label: string } | null = null;
  if (s.point) {
    origin = { ...s.point, label: t("yourLocation") };
  } else if (s.q) {
    const g = await geocode(s.q);
    if (g.status === "unavailable") return note(t("geocodeUnavailable"));
    if (g.status === "not_found") return note(t("notFound", { q: s.q }));
    origin = g;
  } else if (model || s.category) {
    // Nothing but a device or repair: search around the launch city.
    origin = { ...SITE.launchCity, label: t("cityCentre") };
  }
  if (!origin) return note(t("prompt"));

  const all = await searchPartners(origin.lat, origin.lng, s.radiusKm);
  if (all === null) return note(t("searchUnavailable"));
  const nearby = all.filter((p) => matchesServices(p, s.services));
  // Repair type and brand come from what each partner listed.
  const offers = await getOffers(nearby.map((p) => p.id));
  if (offers === null) return note(t("searchUnavailable"));
  let partners = nearby.filter((p) => (slugs.length ? slugs : [null]).some((c) => matchesOffer(offers.get(p.id), c, device ? s.brand : null)));
  // With a model: only shops that list a price for it (and the chosen repair).
  let modelPrices: Map<string, ModelPrice[]> | null = null;
  if (model) {
    modelPrices = await getModelOffers(partners.map((p) => p.id), model.id);
    if (modelPrices === null) return note(t("searchUnavailable"));
    const mp = modelPrices;
    partners = partners.filter((p) =>
      (mp.get(p.id) ?? []).some((r) => !slugs.length || slugs.includes(r.category)),
    );
  }
  const ratings = (await getRatings(partners.map((p) => p.id))) ?? new Map<string, Rating>();

  const filterNames = [...(model ? [model.name] : []), ...(await activeFilterNames(locale, s, mains))];
  const categoryNames = new Map(categories.map((c) => [c.slug, c.name]));
  const brandNames = new Map(((await getBrands(locale)) ?? []).map((b) => [b.slug, b.name]));
  const km = new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", {
    maximumFractionDigits: 1,
  });

  return (
    <section aria-labelledby="results-heading" className="flex flex-col gap-4">
      <h2 id="results-heading" role="status" className="text-xl font-semibold">
        {t("resultCount", { count: partners.length, km: s.radiusKm, place: origin.label })}
      </h2>
      {filterNames.length ? (
        <p className="text-sm text-muted">{t("filtered", { names: filterNames.join(", ") })}</p>
      ) : null}
      {unknownDevice ? <p className="text-sm text-muted">{t("deviceUnknown", { device: unknownDevice })}</p> : null}
      {partners.length ? (
        <ShopMap
          origin={origin}
          label={t("mapLabel")}
          originLabel={origin.label}
          googleLabel={t("openInGoogleMaps")}
          shops={partners.flatMap((p) =>
            p.lat !== null && p.lng !== null
              ? [{ id: p.id, name: p.name, lat: p.lat, lng: p.lng, href: `/${locale}/repair-shop?id=${p.id}`, googleHref: googleMapsUrl(p) }]
              : [],
          )}
        />
      ) : null}
      {partners.length ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {partners.map((p) => (
            <PartnerCard
              key={p.id}
              p={p}
              t={t}
              km={km}
              offer={offers.get(p.id)}
              rating={ratings.get(p.id)}
              category={single}
              locale={locale}
              brandNames={brandNames}
              model={model ? { name: model.name, slug: model.slug, prices: modelPrices?.get(p.id) ?? [] } : null}
              categoryNames={categoryNames}
            />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-border p-6">
          <p className="text-muted">{t("empty")}</p>
          <Link href="/become-partner" className="self-start font-semibold text-primary underline">
            {t("emptyPartner")}
          </Link>
        </div>
      )}
      {partners.length && device ? null : post}
    </section>
  );
}

/** Google Maps at the shop's map position; needs no API key. */
function googleMapsUrl(p: PublicPartner) {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

function PartnerCard({
  p,
  t,
  km,
  offer,
  rating,
  category,
  locale,
  brandNames,
  model,
  categoryNames,
}: {
  p: PublicPartner;
  t: Awaited<ReturnType<typeof getTranslations<"Search">>>;
  km: Intl.NumberFormat;
  offer: Offer | undefined;
  rating: Rating | undefined;
  category: string | null;
  locale: Locale;
  brandNames: Map<string, string>;
  model: { name: string; slug: string; prices: ModelPrice[] } | null;
  categoryNames: Map<string, string>;
}) {
  const price = startingPrice(offer, category);
  const lines = model
    ? summariseModelPrices(model.prices).filter((l) => !category || l.category === category)
    : [];
  const brands = (offer?.brands ?? []).map((b) => brandNames.get(b)).filter(Boolean);
  return (
    <li className="flex flex-col gap-2 rounded-card border border-border p-5">
      <p className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="store" className="h-5 w-5 shrink-0 text-primary" />
        <Link href={{ pathname: "/repair-shop", query: { id: p.id } }} className="text-primary underline">
          {p.name}
        </Link>
      </p>
      {rating ? (
        <p className="flex items-center gap-2 text-sm">
          <Stars value={rating.average} />
          <span>{t("rating", { average: rating.average.toLocaleString(locale === "da" ? "da-DK" : "en-GB"), count: rating.count })}</span>
        </p>
      ) : (
        <p className="text-sm text-muted">{t("noReviews")}</p>
      )}
      <p className="text-sm text-muted">
        {[p.city, t("distance", { km: km.format(p.distanceKm) })].filter(Boolean).join(" · ")}
      </p>
      {p.lat !== null && p.lng !== null ? (
        <a href={googleMapsUrl(p)} target="_blank" rel="noopener noreferrer" className="self-start text-sm font-semibold text-primary underline">
          {t("openInGoogleMaps")}
        </a>
      ) : null}
      <ul className="flex flex-wrap gap-2 text-xs font-semibold" aria-label={t("servicesLegend")}>
        {p.offersDropoff ? <li className="rounded-full bg-card px-3 py-1">{t("services.dropoff")}</li> : null}
        {p.offersPickup ? <li className="rounded-full bg-card px-3 py-1">{t("services.pickup")}</li> : null}
        {p.offersHomeVisit ? <li className="rounded-full bg-card px-3 py-1">{t("services.homeVisit")}</li> : null}
      </ul>
      {model ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold">{t("modelPrices", { model: model.name })}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {lines.flatMap((l) =>
              (category ? l.variants : [{ variant: "", priceOre: l.fromOre, category: l.category }]).map((v) => (
                <li key={`${l.category}-${v.variant}`} className="flex justify-between gap-3 border-b border-border pb-1">
                  <span>
                    {categoryNames.get(l.category) ?? l.category}
                    {v.variant ? ` · ${v.variant}` : ""}
                  </span>
                  <span className="font-semibold whitespace-nowrap">
                    {category || l.variants.length === 1
                      ? formatKr(v.priceOre, locale)
                      : t("priceFrom", { price: formatKr(v.priceOre, locale) })}
                  </span>
                </li>
              )),
            )}
          </ul>
          <Link
            href={{ pathname: "/repair-shop", query: { id: p.id, model: model.slug }, hash: `model-${model.slug}` }}
            className="self-start text-sm font-semibold text-primary underline"
          >
            {t("seeAllPrices")}
          </Link>
        </div>
      ) : price !== null ? (
        <p className="font-semibold">{t("priceFrom", { price: formatKr(price, locale) })}</p>
      ) : category && offer?.categories.includes(category) ? (
        <p className="text-sm text-muted">{t("priceOnQuote")}</p>
      ) : null}
      {brands.length ? <p className="text-sm text-muted">{t("brandsList", { brands: brands.join(", ") })}</p> : null}
    </li>
  );
}

/** Names of the chosen category and brand, for the "showing only" note. */
async function activeFilterNames(locale: Locale, s: SearchParams, mains: MainCategory[]): Promise<string[]> {
  const names: string[] = [];
  if (s.category) {
    const c = [...mains, ...mains.flatMap((m) => m.subs)].find((x) => x.slug === s.category);
    if (c) names.push(c.name);
  }
  if (s.brand) {
    const b = (await getBrands(locale))?.find((x) => x.slug === s.brand);
    if (b) names.push(b.name);
  }
  return names;
}

function CatalogueSelect({
  id,
  name,
  label,
  all,
  items,
  groups,
  allIn,
  value,
}: {
  id: string;
  name: string;
  label: string;
  all: string;
  items: CatalogueItem[] | null;
  /** Main categories: each can be picked as a whole or by single repair. */
  groups?: MainCategory[] | null;
  allIn?: (name: string) => string;
  value: string | null;
}) {
  // Without the catalogue, keep the chosen value so the search still works.
  if (!items) return value ? <input type="hidden" name={name} value={value} /> : null;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={value ?? ""}
        className="min-h-11 rounded-xl border border-border bg-background px-3 text-base"
      >
        <option value="">{all}</option>
        {groups?.map((g) => (
          <optgroup key={g.slug} label={g.name}>
            <option value={g.slug}>{allIn?.(g.name) ?? g.name}</option>
            {g.subs.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </optgroup>
        ))}
        {items.map((i) => (
          <option key={i.slug} value={i.slug}>
            {i.name}
          </option>
        ))}
      </select>
    </div>
  );
}
