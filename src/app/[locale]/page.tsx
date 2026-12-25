import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getSiteSettings, isPartsShopPublished } from "@/lib/site-settings";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageAddress, structuredData } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { getCategories, getFeaturedPartners, getLatestReviews, getMainCategories, getModels } from "@/lib/catalogue";
import { DeviceCards, getDeviceGroups } from "@/components/site/DeviceCards";
import Icon, { type IconName } from "@/components/site/Icon";
import CategoryPicture from "@/components/site/CategoryPicture";
import { getUserAccess } from "@/lib/auth/access";
import CategoryGrid from "@/components/site/CategoryGrid";
import { OpenTaskCard, loadOpenTasks } from "@/components/tasks/OpenTasks";
import ShopMap from "@/components/search/ShopMap";
import { SITE, showShopCount, siteBaseUrl } from "@/lib/site";

// Homepage (spec section 10). Only real data is shown: brands, categories
// and partners come from the database. No invented providers, prices,
// ratings or reviews (CLAUDE.md honesty rules).

const section = "mx-auto w-full max-w-7xl px-4 sm:px-6";
const ctaSecondary = "btn-outline";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  return pageAddress(toLocale((await params).locale), ""); // title and text come from the layout
}

/** Who is behind the site, for search engines. Only facts that are also on the page. */
function Organisation({ locale }: { locale: Locale }) {
  const base = siteBaseUrl();
  const { company } = SITE;
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData({
      "@graph": [
        { "@type": "WebSite", "@id": `${base}/#website`, name: "RepairNearMe", url: `${base}/${locale}`, inLanguage: locale, publisher: { "@id": `${base}/#organization` } },
        {
          "@type": "Organization", "@id": `${base}/#organization`, name: "RepairNearMe", legalName: company.name, url: base, vatID: `DK${company.cvr}`,
          email: SITE.contactEmail, telephone: `+45 ${company.phone}`,
          address: { "@type": "PostalAddress", streetAddress: company.street, postalCode: company.postcode, addressLocality: company.city, addressCountry: "DK" },
        },
      ],
    }) }} />
  );
}

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Home" });
  const settings = await getSiteSettings();
  const partsPublished = await isPartsShopPublished();

  return (
    <div className="flex flex-col gap-20 pb-20 sm:gap-28">
      <Organisation locale={locale} />
      {/* 1. Hero card: headline, two actions, quick search, device visual */}
      <section aria-labelledby="hero-heading" className={`${section} pt-4 sm:pt-6`}>
        <div className="relative grid grid-cols-1 gap-10 overflow-hidden rounded-card bg-background px-5 py-10 [&>*]:min-w-0 sm:px-10 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-12 lg:px-14">
          <div className="relative z-10 flex flex-col gap-6">
            <p className="eyebrow">{t("hero.eyebrow")}</p>
            <h1 id="hero-heading" className="text-[2.25rem] font-extrabold leading-[1.05] break-words tracking-tight text-ink sm:text-6xl">
              {settings[`hero_title_${locale}`] || (
                <>
                  {t("hero.titleLead")}{" "}
                  <span className="block text-primary">{t("hero.titleAccent")}</span>
                </>
              )}
            </h1>
            <p className="max-w-xl text-lg leading-8 text-muted">{settings[`hero_subtitle_${locale}`] || t("hero.lead")}</p>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link href="/tasks" className="btn-primary min-h-13 px-5 text-base">
                {t("hero.ctaPost")}
                <Icon name="arrowRight" className="h-5 w-5" />
              </Link>
              <Link href="/tasks/open" className="btn min-h-13 bg-ink px-5 text-base text-white hover:bg-primary">
                <Icon name="board" className="h-5 w-5" />
                {t("hero.ctaPosted")}
              </Link>
              <Link href="/find-repair" className="btn-outline min-h-13 px-5 text-base">
                <Icon name="search" className="h-5 w-5" />
                {t("hero.ctaFind")}
              </Link>
              <Link href="/become-partner" className="btn-outline min-h-13 px-5 text-base">
                <Icon name="handshake" className="h-5 w-5" />
                {t("hero.ctaJoin")}
              </Link>
              {partsPublished ? (
                <Link href="/parts" className="btn-outline min-h-13 whitespace-nowrap px-5 text-base">
                  {t("hero.ctaParts")}
                </Link>
              ) : null}
            </div>
            <form
              action={`/${locale}/find-repair`}
              method="get"
              role="search"
              aria-label={t("hero.searchLabel")}
              className="flex max-w-xl items-center gap-2 rounded-full border border-border bg-background p-1.5 pl-4 shadow-sm focus-within:border-primary"
            >
              <Icon name="search" className="h-5 w-5 shrink-0 text-muted" />
              <label htmlFor="hero-q" className="sr-only">{t("hero.quickLabel")}</label>
              <input id="hero-q" name="q" type="search" list="hero-models" autoComplete="off"
                placeholder={t("hero.quickPlaceholder")}
                className="min-h-11 min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted" />
              <Suspense fallback={null}>
                <ModelOptions />
              </Suspense>
              <button type="submit" className="btn min-h-11 bg-ink px-5 text-white hover:bg-primary">{t("hero.submit")}</button>
            </form>
          </div>
          <Suspense fallback={<div className="h-72 rounded-card bg-background/60 sm:h-96" />}>
            <HeroVisual locale={locale} />
          </Suspense>
        </div>
      </section>

      <TrustBar locale={locale} />

      {/* The newest posted problems; nothing is shown while none are open. */}
      <Suspense fallback={null}>
        <LatestPosted locale={locale} />
      </Suspense>

      <Suspense fallback={null}>
        <Categories locale={locale} />
      </Suspense>

      <Suspense fallback={null}>
        <Devices locale={locale} />
      </Suspense>

      {/* How it works in three steps; the full journey is on /how-it-works. */}
      <section aria-labelledby="how-heading" className={section}>
        <h2 id="how-heading" className="section-title">{t("how.heading")}</h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {(t.raw("how.steps") as { title: string; body: string }[]).map((s, i) => (
            <li key={s.title} className="surface flex flex-col gap-3">
              <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-ink font-bold text-white">{i + 1}</span>
              <h3 className="text-lg font-semibold text-ink">{s.title}</h3>
              <p className="text-sm leading-6 text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
        <Link href="/how-it-works" className={`${ctaSecondary} mt-6`}>
          {t("how.more")}
        </Link>
      </section>

      {/* Shops near you: live map of approved partners */}
      <section aria-labelledby="nearby-heading" className={section}>
        <h2 id="nearby-heading" className="section-title">{t("nearby.heading")}</h2>
        <p className="section-lead">{t("nearby.intro")}</p>
        <div className="mt-8">
          <Suspense fallback={<div className="h-80 rounded-card bg-card" />}>
            <HeroMap locale={locale} />
          </Suspense>
        </div>
      </section>

      {/* Real reviews only; nothing is shown until there are some. */}
      <Suspense fallback={null}>
        <Reviews locale={locale} />
      </Suspense>

      {/* Not built yet: kept in code, shown only when the config allows it. */}
      {SITE.publicDisplay.showComingLater ? (
        <>
          <Availability locale={locale} />
          <Rewards locale={locale} />
        </>
      ) : null}

      {/* Become a partner, and a short FAQ teaser */}
      <div className={`${section} grid gap-6 lg:grid-cols-[1.2fr_1fr]`}>
        <section aria-labelledby="partner-heading" className="flex flex-col gap-4 rounded-card bg-ink p-8 text-white sm:p-10">
          <h2 id="partner-heading" className="text-2xl font-bold tracking-tight sm:text-3xl">
            {t("partner.heading")}
          </h2>
          <p className="max-w-2xl text-white/85">{t("partner.body")}</p>
          <Link href="/become-partner" className="btn mt-auto self-start bg-primary text-white hover:bg-primary-hover">
            {t("partner.cta")}
          </Link>
        </section>
        <FaqTeaser locale={locale} />
      </div>
    </div>
  );
}


/** Up to three newest open requests, and an invitation to post while there are fewer. */
async function LatestPosted({ locale }: { locale: Locale }) {
  await connection();
  const tasks = await loadOpenTasks(3);
  if (!tasks?.length) return null;
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section aria-labelledby="posted-heading" className={section}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="posted-heading" className="section-title">{t("posted.heading")}</h2>
        <Link href="/tasks/open" className="btn min-h-11 bg-ink px-5 text-white hover:bg-primary">
          {t("posted.all")}
          <Icon name="arrowRight" className="h-5 w-5" />
        </Link>
      </div>
      <p className="section-lead">{t("posted.intro")}</p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tasks.map((task) => <OpenTaskCard key={task.id} task={task} locale={locale} heading="h3" />)}
        {tasks.length < 3 ? (
          <li className="flex flex-col gap-3 rounded-card border-2 border-dashed border-border p-6">
            <h3 className="text-lg font-semibold">{t("posted.yoursTitle")}</h3>
            <p className="text-sm text-muted">{t("posted.yoursBody")}</p>
            <Link href="/tasks" className="btn-outline mt-auto self-start">{t("posted.yoursCta")}</Link>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

// 2. Every main category, straight from the database.
async function Categories({ locale }: { locale: Locale }) {
  const mains = await getMainCategories(locale);
  if (!mains?.length) return null;
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section aria-labelledby="categories-heading" className={section}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="categories-heading" className="section-title">{t("categories.heading")}</h2>
        <Link href="/repairs" className="link">{t("categories.all")}</Link>
      </div>
      <p className="section-lead">{t("categories.intro")}</p>
      <div className="mt-8"><CategoryGrid mains={mains} /></div>
    </section>
  );
}

/** Model names for the hero's device field (browser suggestions). */
async function ModelOptions() {
  const models = await getModels();
  if (!models?.length) return null;
  return (
    <datalist id="hero-models">
      {models.map((m) => <option key={m.id} value={m.name} />)}
    </datalist>
  );
}






async function Availability({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.availability" });
  const now = t.raw("nowItems") as string[];
  const later = t.raw("laterItems") as string[];
  return (
    <section aria-labelledby="availability-heading" className={section}>
      <h2 id="availability-heading" className="section-title">{t("heading")}</h2>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="surface">
          <h3 className="flex items-center gap-2 font-semibold"><span className="badge-success">{t("now")}</span></h3>
          <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-sm leading-6">
            {now.map((x) => <li key={x}>{x}</li>)}
          </ul>
        </div>
        <div className="surface">
          <h3 className="flex items-center gap-2 font-semibold"><span className="badge-warning">{t("later")}</span></h3>
          <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-sm leading-6 text-muted">
            {later.map((x) => <li key={x}>{x}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

// Loyalty programme: introduced as "coming later". No points or balances are
// shown, because none are collected yet.
async function Rewards({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.rewards" });
  const tiers = t.raw("tiers") as { name: string; body: string }[];
  return (
    <section aria-labelledby="rewards-heading" className={section}>
      <div className="surface-muted flex flex-col gap-4">
        <h2 id="rewards-heading" className="section-title flex flex-wrap items-center gap-3">
          {t("heading")} <span className="badge-warning text-sm">{t("badge")}</span>
        </h2>
        <p className="max-w-3xl text-muted">{t("body")}</p>
        <ul className="grid gap-3 sm:grid-cols-3">
          {tiers.map((tier) => (
            <li key={tier.name} className="rounded-card border border-border bg-background p-4">
              <h3 className="font-semibold">{tier.name}</h3>
              <p className="mt-1 text-sm text-muted">{tier.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Live map of approved shops near the city centre (OpenStreetMap, no key). */
async function HeroMap({ locale }: { locale: Locale }) {
  const [partners, t, ts] = await Promise.all([
    getFeaturedPartners(),
    getTranslations({ locale, namespace: "Home.hero" }),
    getTranslations({ locale, namespace: "Search" }),
  ]);
  const shops = (partners ?? []).flatMap((p) =>
    p.lat !== null && p.lng !== null
      ? [{ id: p.id, name: p.name, lat: p.lat, lng: p.lng, href: `/${locale}/repair-shop?id=${p.id}`,
          googleHref: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` }]
      : [],
  );
  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-background shadow-[0_1px_2px_rgba(45,42,42,0.05)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="flex items-center gap-2 font-semibold text-ink">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-success" />
          {showShopCount(shops.length) ? t("mapHeading", { count: shops.length }) : t("mapHeadingPlain")}
        </p>
        <Link href="/find-repair" className="link text-sm">
          {t("mapCta")}
        </Link>
      </div>
      <div className="overflow-hidden rounded-xl bg-background text-foreground">
        <ShopMap origin={SITE.launchCity} shops={shops} label={t("mapLabel")} originLabel={t("mapCentre")}
          googleLabel={ts("openInGoogleMaps")} className="h-80 lg:h-[26rem]" />
      </div>
      <p className="px-1 text-xs text-muted">{shops.length ? t("mapNote") : t("mapEmpty")}</p>
    </div>
  );
}

/** Trust strip under the hero: real facts only (company data from SITE). */
async function TrustBar({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.trust" });
  const c = SITE.company;
  const items: { icon: IconName; title: string; body: string }[] = [
    { icon: "shield", title: t("company.title", { cvr: c.cvr }), body: t("company.body", { name: c.name }) },
    { icon: "store", title: t("shop.title", { city: c.city }), body: `${c.street}, ${c.postcode} ${c.city}` },
    { icon: "tag", title: t("prices.title"), body: t("prices.body") },
    { icon: "card", title: t("mobilepay.title"), body: t("mobilepay.body") },
    { icon: "check", title: t("approval.title"), body: t("approval.body") },
  ];
  return (
    <section aria-label={t("label")} className={`${section} -mt-10 sm:-mt-16`}>
      {/* Phone: one list with lines between rows. Tablet: two columns with lines
          between rows. Desktop: five equal columns with thin vertical lines. */}
      <ul className="grid rounded-card border border-border bg-background px-5 shadow-[0_10px_30px_-18px_rgba(45,42,42,0.35)] sm:grid-cols-2 sm:gap-x-8 sm:px-6 lg:grid-cols-5 lg:gap-x-0 lg:px-2 lg:py-5">
        {items.map((i, n) => (
          <li
            key={i.icon}
            className={`flex items-center gap-3 py-4 ${n > 0 ? "border-t border-border" : ""} ${n === 1 ? "sm:border-t-0" : ""} ${n === items.length - 1 ? "sm:col-span-2 lg:col-span-1" : ""} lg:border-t-0 lg:px-5 lg:py-1 ${n > 0 ? "lg:border-l" : ""}`}
          >
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card text-ink">
              <Icon name={i.icon} className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[0.95rem] font-semibold leading-6 text-ink">{i.title}</span>
              <span className="block text-sm leading-5 text-muted">{i.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Three common questions from the FAQ page, linking to the full list. */
async function FaqTeaser({ locale }: { locale: Locale }) {
  const [t, tf] = await Promise.all([
    getTranslations({ locale, namespace: "Home.faqTeaser" }),
    getTranslations({ locale, namespace: "Pages.faq" }),
  ]);
  const qs = (tf.raw("sections") as { heading: string; body: string[] }[]).slice(0, 3);
  return (
    <section aria-labelledby="faq-teaser-heading" className="surface flex flex-col gap-4">
      <h2 id="faq-teaser-heading" className="text-2xl font-bold tracking-tight text-ink">{t("heading")}</h2>
      <ul className="flex flex-col divide-y divide-border">
        {qs.map((q) => (
          <li key={q.heading} className="py-3">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-ink">
                {q.heading}
                <Icon name="arrowRight" className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-90" />
              </summary>
              <p className="mt-2 text-sm leading-6 text-muted">{q.body[0]}</p>
            </details>
          </li>
        ))}
      </ul>
      <Link href="/faq" className="link mt-auto self-start">{t("all")}</Link>
    </section>
  );
}

/** Right side of the hero: a wall of the categories, with two facts that are always true. */
async function HeroVisual({ locale }: { locale: Locale }) {
  const [mains, partners, t] = await Promise.all([
    getMainCategories(locale),
    getFeaturedPartners(),
    getTranslations({ locale, namespace: "Home.hero" }),
  ]);
  const count = partners?.length ?? 0;
  const tiles = (mains ?? []).slice(0, 12);
  return (
    <div className="relative flex flex-col justify-between gap-4 overflow-hidden rounded-card bg-gradient-to-br from-card via-background to-sky-soft p-4 sm:p-6">
      <div className="flex items-center gap-3 self-start rounded-full bg-background py-1.5 pl-1.5 pr-4 text-ink shadow-lg ring-1 ring-black/5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-white">
          <Icon name="shield" className="h-4 w-4" />
        </span>
        <span className="text-sm font-bold">{showShopCount(count) ? t("chipShops", { count }) : t("chipShopsNone")}</span>
      </div>
      <ul aria-label={t("tilesLabel")} className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3">
        {tiles.map((m) => (
          <li key={m.slug}>
            <Link href={`/repairs/${m.slug}`} className="group flex h-full flex-col gap-1.5 rounded-2xl text-ink hover:text-primary">
              <CategoryPicture slug={m.slug} icon={m.icon} image={m.image} iconClass="h-9 w-9 sm:h-10 sm:w-10"
                className="aspect-square w-full rounded-2xl shadow-sm ring-1 ring-black/5 transition group-hover:-translate-y-0.5 group-hover:shadow-md group-hover:ring-2 group-hover:ring-primary" />
              <span className="hyphens-auto break-words text-center text-xs font-semibold leading-4">{m.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Suspense fallback={null}><ChangePictures locale={locale} /></Suspense>
      <div className="flex items-center gap-3 self-end rounded-full bg-background py-1.5 pl-1.5 pr-4 text-ink shadow-lg ring-1 ring-black/5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-success-soft text-success">
          <Icon name="tag" className="h-4 w-4" />
        </span>
        <span className="text-sm leading-tight">
          <span className="font-bold">{t("chipPrice")}</span>
          <span className="hidden text-muted sm:inline"> · {t("chipPriceSub")}</span>
        </span>
      </div>
    </div>
  );
}

/** A shortcut for admins only; everyone else sees nothing here. */
async function ChangePictures({ locale }: { locale: Locale }) {
  const access = await getUserAccess();
  if (!access?.access.platformRoles.includes("admin")) return null;
  const t = await getTranslations({ locale, namespace: "AdminCategoryPictures" });
  return <Link href="/admin/category-pictures" className="btn-outline self-start text-sm">{t("shortcut")}</Link>;
}

/** "Which device needs fixing?" cards plus popular repair links. */
async function Devices({ locale }: { locale: Locale }) {
  const [groups, categories, t] = await Promise.all([
    getDeviceGroups(locale),
    getCategories(locale),
    getTranslations({ locale, namespace: "Home.devices" }),
  ]);
  if (!groups.length) return null;
  const wanted = ["screen-replacement", "battery-replacement", "charging-port"];
  const cats = wanted.flatMap((slug) => categories?.find((c) => c.slug === slug) ?? []);
  const popular = groups.slice(0, 2).flatMap((g) =>
    cats.map((c) => ({ key: `${g.key}-${c.slug}`, label: t("popularItem", { repair: c.name, device: g.label }), brand: g.brand, category: c.slug })),
  );
  return (
    <section aria-labelledby="devices-heading" className={section}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="devices-heading" className="section-title">{t("heading")}</h2>
        <Link href="/devices" className="link">{t("all")}</Link>
      </div>
      <div className="mt-6">
        <DeviceCards groups={groups} locale={locale} limit={6} />
      </div>
      {popular.length ? (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-muted">{t("popularHeading")}</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {popular.map((p) => (
              <li key={p.key}>
                <Link
                  href={{ pathname: "/find-repair", query: { brand: p.brand, category: p.category } }}
                  className="inline-flex min-h-10 items-center rounded-full border border-border bg-background px-4 text-sm font-medium text-ink hover:border-primary hover:text-primary"
                >
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}


// 9. Customer reviews: only real reviews from completed repairs (none are invented).
async function Reviews({ locale }: { locale: Locale }) {
  const [reviews, t] = await Promise.all([getLatestReviews(), getTranslations({ locale, namespace: "Home.reviews" })]);
  const day = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
  if (!reviews?.length) return null;
  return (
    <section aria-labelledby="reviews-heading" className={section}>
      <h2 id="reviews-heading" className="section-title">{t("heading")}</h2>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {reviews.map((r, i) => (
          <li key={i} className="flex flex-col gap-3 rounded-card border border-border bg-background p-6">
            <p className="flex gap-0.5 text-[#f59e0b]" aria-label={t("stars", { rating: r.rating })}>
              {Array.from({ length: 5 }, (_, n) => (
                <Icon key={n} name="star" className={`h-5 w-5 ${n < r.rating ? "" : "opacity-25"}`} />
              ))}
            </p>
            <blockquote className="leading-7 text-ink">“{r.comment}”</blockquote>
            <p className="mt-auto text-sm text-muted">
              <Link href={{ pathname: "/repair-shop", query: { id: r.shopId } }} className="link">{r.shopName}</Link> · {day.format(new Date(r.createdAt))}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
