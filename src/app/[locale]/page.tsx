import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getSiteSettings } from "@/lib/site-settings";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getBrands, getCategories, getFeaturedPartners, getModelImages, getModels } from "@/lib/catalogue";
import Icon, { type IconName } from "@/components/site/Icon";
import { ServiceOptions } from "@/components/site/ServiceOptions";
import { HowItWorksSteps } from "@/components/site/HowItWorksSteps";

// Homepage (spec section 10). Only real data is shown: brands, categories
// and partners come from the database. No invented providers, prices,
// ratings or reviews (CLAUDE.md honesty rules).

const section = "mx-auto w-full max-w-6xl px-4 sm:px-6";
const ctaPrimary =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover";
const ctaSecondary =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-foreground px-6 font-semibold hover:bg-card";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Home" });
  const settings = await getSiteSettings();

  return (
    <div className="flex flex-col gap-16 pb-16 sm:gap-24">
      {/* 1 + 2. Hero with location search / find repair near me */}
      <section aria-labelledby="hero-heading" className="bg-card">
        <div className={`${section} flex flex-col gap-6 py-12 sm:py-20`}>
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">
            {t("hero.eyebrow")}
          </p>
          <h1
            id="hero-heading"
            className="max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl"
          >
            {settings[`hero_title_${locale}`] || t("hero.title")}
          </h1>
          <p className="max-w-2xl text-lg leading-8 text-muted">{settings[`hero_subtitle_${locale}`] || t("hero.intro")}</p>
          <form
            action={`/${locale}/find-repair`}
            method="get"
            role="search"
            aria-label={t("hero.searchLabel")}
            className="flex w-full max-w-2xl flex-col gap-3 rounded-card border border-border bg-background p-3 shadow-sm sm:flex-row sm:items-end"
          >
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor="hero-device" className="px-1 text-sm font-semibold">
                {t("hero.deviceLabel")}
              </label>
              <input
                id="hero-device"
                name="device"
                type="text"
                list="hero-models"
                autoComplete="off"
                placeholder={t("hero.devicePlaceholder")}
                className="min-h-11 rounded-xl border border-border px-3 text-base"
              />
              <Suspense fallback={null}>
                <ModelOptions />
              </Suspense>
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor="hero-q" className="px-1 text-sm font-semibold">
                {t("hero.inputLabel")}
              </label>
              <input
                id="hero-q"
                name="q"
                type="text"
                autoComplete="street-address"
                placeholder={t("hero.inputPlaceholder")}
                className="min-h-11 rounded-xl border border-border px-3 text-base"
              />
            </div>
            <button type="submit" className={`${ctaPrimary} gap-2`}>
              <Icon name="search" className="h-5 w-5" />
              {t("hero.submit")}
            </button>
          </form>
          <p className="text-sm text-muted">{t("hero.hint")}</p>
        </div>
      </section>

      <Suspense fallback={null}>
        <Categories locale={locale} />
      </Suspense>

      {/* 3. Four service options */}
      <section aria-labelledby="services-heading" className={section}>
        <h2 id="services-heading" className="text-3xl font-bold tracking-tight">
          {t("services.heading")}
        </h2>
        <p className="mt-2 max-w-2xl text-muted">{t("services.intro")}</p>
        <ServiceOptions locale={locale} />
      </section>

      <Suspense fallback={null}>
        <Brands locale={locale} />
      </Suspense>

      <Suspense fallback={null}>
        <PopularModels locale={locale} />
      </Suspense>

      <Suspense fallback={null}>
        <FeaturedPartners locale={locale} />
      </Suspense>

      {/* 6. How it works */}
      <section aria-labelledby="how-heading" className={section}>
        <h2 id="how-heading" className="text-3xl font-bold tracking-tight">
          {t("how.heading")}
        </h2>
        <HowItWorksSteps locale={locale} />
        <Link href="/how-it-works" className={`${ctaSecondary} mt-6`}>
          {t("how.more")}
        </Link>
      </section>

      <ProtectionPromise locale={locale} />
      <PartQuality locale={locale} />
      <Availability locale={locale} />

      {/* 7 + 8. Pickup and delivery, business repairs */}
      <div className={`${section} grid gap-6 md:grid-cols-2`}>
        <FeatureCard
          id="pickup"
          icon="truck"
          title={t("pickup.heading")}
          body={t("pickup.body")}
          note={t("pickup.note")}
        />
        <FeatureCard
          id="business"
          icon="building"
          title={t("business.heading")}
          body={t("business.body")}
          link={{ href: "/business", label: t("business.cta") }}
        />
      </div>

      {/* 9. Customer reviews: only real reviews from completed repairs. */}
      <section aria-labelledby="reviews-heading" className={section}>
        <h2 id="reviews-heading" className="text-3xl font-bold tracking-tight">
          {t("reviews.heading")}
        </h2>
        <div className="mt-6 flex items-start gap-4 rounded-card border border-border p-6">
          <Icon name="star" className="h-6 w-6 shrink-0 text-primary" />
          <p className="text-muted">{t("reviews.empty")}</p>
        </div>
      </section>

      <Rewards locale={locale} />

      {/* 10. Become a repair partner */}
      <section aria-labelledby="partner-heading" className={section}>
        <div className="flex flex-col gap-4 rounded-card bg-primary p-8 text-primary-foreground sm:p-12">
          <h2 id="partner-heading" className="text-3xl font-bold tracking-tight">
            {t("partner.heading")}
          </h2>
          <p className="max-w-2xl text-lg opacity-90">{t("partner.body")}</p>
          <Link
            href="/become-partner"
            className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-background px-6 font-semibold text-foreground hover:bg-card"
          >
            {t("partner.cta")}
          </Link>
        </div>
      </section>
    </div>
  );
}

function FeatureCard({
  id,
  icon,
  title,
  body,
  note,
  link,
}: {
  id: string;
  icon: IconName;
  title: string;
  body: string;
  note?: string;
  link?: { href: "/business"; label: string };
}) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-3 rounded-card border border-border bg-card p-6"
    >
      <Icon name={icon} className="h-8 w-8 text-primary" />
      <h2 id={`${id}-heading`} className="text-2xl font-bold tracking-tight">
        {title}
      </h2>
      <p className="text-muted">{body}</p>
      {note ? <p className="text-sm font-semibold">{note}</p> : null}
      {link ? (
        <Link href={link.href} className={`${ctaSecondary} self-start`}>
          {link.label}
        </Link>
      ) : null}
    </section>
  );
}

// 2. Find repair near me: real repair categories, each starts a search.
async function Categories({ locale }: { locale: Locale }) {
  const categories = await getCategories(locale);
  if (!categories?.length) return null;
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section aria-labelledby="categories-heading" className={section}>
      <h2 id="categories-heading" className="text-3xl font-bold tracking-tight">
        {t("categories.heading")}
      </h2>
      <ul className="mt-6 flex flex-wrap gap-2">
        {categories.map((c) => (
          <li key={c.slug}>
            <Link
              href={{ pathname: "/find-repair", query: { category: c.slug } }}
              className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium hover:border-primary hover:text-primary"
            >
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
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

/** Models with a picture, newest first per brand: one tap searches shops that repair it. */
async function PopularModels({ locale }: { locale: Locale }) {
  const [models, images] = await Promise.all([getModels(), getModelImages()]);
  const shown = (models ?? []).filter((m) => images.has(`${m.brand}/${m.slug}`)).slice(0, 12);
  if (!shown.length) return null;
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section aria-labelledby="models-heading" className={section}>
      <h2 id="models-heading" className="text-3xl font-bold tracking-tight">
        {t("models.heading")}
      </h2>
      <p className="mt-2 max-w-2xl text-muted">{t("models.intro")}</p>
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {shown.map((m) => (
          <li key={m.id}>
            <Link
              href={{ pathname: "/find-repair", query: { device: m.name } }}
              className="flex h-full flex-col items-center gap-2 rounded-card border border-border bg-card p-3 text-center text-sm font-semibold hover:border-primary hover:text-primary"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={images.get(`${m.brand}/${m.slug}`)} alt="" width={96} height={96} loading="lazy" className="h-24 w-24 object-contain" />
              {m.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// 4. Popular phone brands (catalogue).
async function Brands({ locale }: { locale: Locale }) {
  const brands = await getBrands(locale);
  if (!brands?.length) return null;
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section aria-labelledby="brands-heading" className={section}>
      <h2 id="brands-heading" className="text-3xl font-bold tracking-tight">
        {t("brands.heading")}
      </h2>
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {brands.map((b) => (
          <li key={b.slug}>
            <Link
              href={{ pathname: "/find-repair", query: { brand: b.slug } }}
              className="flex min-h-16 items-center justify-center gap-2 rounded-card border border-border bg-card px-3 text-center font-semibold hover:border-primary hover:text-primary"
            >
              <Icon name="phone" className="h-5 w-5 shrink-0" />
              {b.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// 5. Featured local repair providers: approved partners only.
async function FeaturedPartners({ locale }: { locale: Locale }) {
  const partners = await getFeaturedPartners();
  const t = await getTranslations({ locale, namespace: "Home" });
  const km = new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", {
    maximumFractionDigits: 1,
  });
  return (
    <section aria-labelledby="featured-heading" className={section}>
      <h2 id="featured-heading" className="text-3xl font-bold tracking-tight">
        {t("featured.heading")}
      </h2>
      {partners && partners.length > 0 ? (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {partners.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 rounded-card border border-border p-5">
              <p className="flex items-center gap-2 text-lg font-semibold">
                <Icon name="store" className="h-5 w-5 shrink-0 text-primary" />
                <Link href={{ pathname: "/repair-shop", query: { id: p.id } }} className="text-primary underline">
                  {p.name}
                </Link>
              </p>
              <p className="text-sm text-muted">
                {[p.city, t("featured.distance", { km: km.format(p.distanceKm) })]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <ul className="flex flex-wrap gap-2 text-xs font-semibold">
                {p.offersDropoff ? <Badge>{t("featured.dropoff")}</Badge> : null}
                {p.offersPickup ? <Badge>{t("featured.pickup")}</Badge> : null}
                {p.offersHomeVisit ? <Badge>{t("featured.homeVisit")}</Badge> : null}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-6 flex flex-col gap-3 rounded-card border border-border p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted">{t("featured.empty")}</p>
          <Link href="/become-partner" className={ctaSecondary}>
            {t("featured.emptyCta")}
          </Link>
        </div>
      )}
    </section>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return <li className="rounded-full bg-card px-3 py-1">{children}</li>;
}

type Item = { title: string; body: string };

// Trust: only promises the platform keeps today (approval gate, price list,
// status history, support cases). Payment and warranty are stated as they are.
async function ProtectionPromise({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.protection" });
  const items = t.raw("items") as Item[];
  return (
    <section aria-labelledby="protection-heading" className={section}>
      <h2 id="protection-heading" className="text-3xl font-bold tracking-tight">{t("heading")}</h2>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <li key={i.title} className="surface flex gap-3">
            <Icon name="check" className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div>
              <h3 className="font-semibold">{i.title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted">{i.body}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <p className="alert-info">{t("payment")}</p>
        <p className="alert-info">{t("warranty")}</p>
      </div>
    </section>
  );
}

async function PartQuality({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.parts" });
  const tiers = t.raw("tiers") as { name: string; parts: string; body: string }[];
  return (
    <section aria-labelledby="parts-heading" className={section}>
      <h2 id="parts-heading" className="text-3xl font-bold tracking-tight">{t("heading")}</h2>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        {tiers.map((tier) => (
          <li key={tier.name} className="surface-muted flex flex-col gap-2">
            <h3 className="text-xl font-bold">{tier.name}</h3>
            <p className="text-sm font-semibold text-accent">{tier.parts}</p>
            <p className="text-sm leading-6 text-muted">{tier.body}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-3xl text-sm text-muted">{t("note")}</p>
    </section>
  );
}

async function Availability({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.availability" });
  const now = t.raw("nowItems") as string[];
  const later = t.raw("laterItems") as string[];
  return (
    <section aria-labelledby="availability-heading" className={section}>
      <h2 id="availability-heading" className="text-3xl font-bold tracking-tight">{t("heading")}</h2>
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
        <h2 id="rewards-heading" className="flex flex-wrap items-center gap-3 text-3xl font-bold tracking-tight">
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
