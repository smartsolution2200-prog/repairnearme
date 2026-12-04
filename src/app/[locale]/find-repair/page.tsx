import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getBrands, getCategories, searchPartners, type PublicPartner } from "@/lib/catalogue";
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

type Raw = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/find-repair">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Search" });
  return { title: t("title"), description: t("intro") };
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
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("title")}</h1>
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
  const keep: Record<string, string | string[]> = { radius: String(s.radiusKm) };
  if (s.services.length) keep.service = s.services;
  if (s.category) keep.category = s.category;
  if (s.brand) keep.brand = s.brand;

  return (
    <>
      <form
        action={`/${locale}/find-repair`}
        method="get"
        role="search"
        aria-label={t("formLabel")}
        className="flex flex-col gap-4 rounded-card border border-border bg-card p-4 sm:p-6"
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
        {s.category ? <input type="hidden" name="category" value={s.category} /> : null}
        {s.brand ? <input type="hidden" name="brand" value={s.brand} /> : null}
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
      <Results locale={locale} s={s} />
    </>
  );
}

async function Results({ locale, s }: { locale: Locale; s: SearchParams }) {
  const t = await getTranslations({ locale, namespace: "Search" });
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
  }
  if (!origin) return note(t("prompt"));

  const all = await searchPartners(origin.lat, origin.lng, s.radiusKm);
  if (all === null) return note(t("searchUnavailable"));
  const partners = all.filter((p) => matchesServices(p, s.services));

  const filterNames = await activeFilterNames(locale, s);
  const km = new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", {
    maximumFractionDigits: 1,
  });

  return (
    <section aria-labelledby="results-heading" className="flex flex-col gap-4">
      <h2 id="results-heading" role="status" className="text-xl font-semibold">
        {t("resultCount", { count: partners.length, km: s.radiusKm, place: origin.label })}
      </h2>
      {filterNames.length ? (
        <p className="text-sm text-muted">{t("filterNotYet", { names: filterNames.join(", ") })}</p>
      ) : null}
      {partners.length ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {partners.map((p) => (
            <PartnerCard key={p.id} p={p} t={t} km={km} />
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
    </section>
  );
}

function PartnerCard({
  p,
  t,
  km,
}: {
  p: PublicPartner;
  t: Awaited<ReturnType<typeof getTranslations<"Search">>>;
  km: Intl.NumberFormat;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-card border border-border p-5">
      <p className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="store" className="h-5 w-5 text-primary" />
        {p.name}
      </p>
      <p className="text-sm text-muted">
        {[p.city, t("distance", { km: km.format(p.distanceKm) })].filter(Boolean).join(" · ")}
      </p>
      <ul className="flex flex-wrap gap-2 text-xs font-semibold" aria-label={t("servicesLegend")}>
        {p.offersDropoff ? <li className="rounded-full bg-card px-3 py-1">{t("services.dropoff")}</li> : null}
        {p.offersPickup ? <li className="rounded-full bg-card px-3 py-1">{t("services.pickup")}</li> : null}
        {p.offersHomeVisit ? <li className="rounded-full bg-card px-3 py-1">{t("services.homeVisit")}</li> : null}
      </ul>
    </li>
  );
}

/** Names of the chosen category/brand, which partners cannot be filtered by yet. */
async function activeFilterNames(locale: Locale, s: SearchParams): Promise<string[]> {
  const names: string[] = [];
  if (s.category) {
    const c = (await getCategories(locale))?.find((x) => x.slug === s.category);
    if (c) names.push(c.name);
  }
  if (s.brand) {
    const b = (await getBrands(locale))?.find((x) => x.slug === s.brand);
    if (b) names.push(b.name);
  }
  return names;
}
