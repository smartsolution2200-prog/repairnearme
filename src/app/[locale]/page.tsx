import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getSiteSettings, isPartsShopPublished } from "@/lib/site-settings";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getCategories, getFeaturedPartners, getModels, getReviews } from "@/lib/catalogue";
import { FaqList } from "@/components/site/Faq";
import { DeviceCards, getDeviceGroups } from "@/components/site/DeviceCards";
import Icon, { type IconName } from "@/components/site/Icon";
import { ServiceOptions } from "@/components/site/ServiceOptions";
import { HowItWorksSteps } from "@/components/site/HowItWorksSteps";
import ShopMap from "@/components/search/ShopMap";
import { SITE } from "@/lib/site";

// Homepage (spec section 10). Only real data is shown: brands, categories
// and partners come from the database. No invented providers, prices,
// ratings or reviews (CLAUDE.md honesty rules).

const section = "mx-auto w-full max-w-7xl px-4 sm:px-6";
const ctaSecondary = "btn-outline";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Home" });
  const settings = await getSiteSettings();
  const partsPublished = await isPartsShopPublished();

  return (
    <div className="flex flex-col gap-16 pb-16 sm:gap-20">
      {/* 1. Hero card: headline, two actions, quick search, device visual */}
      <section aria-labelledby="hero-heading" className={`${section} pt-4 sm:pt-6`}>
        <div className="relative grid grid-cols-1 gap-10 overflow-hidden rounded-[1.75rem] bg-card px-5 py-10 [&>*]:min-w-0 sm:px-10 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-12 lg:px-14">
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
              <Link href="/devices" className="btn-primary min-h-13 whitespace-nowrap px-5 text-base">
                {t("hero.ctaPrimary")}
                <Icon name="arrowRight" className="h-5 w-5" />
              </Link>
              <Link href="/find-repair" className="btn-outline min-h-13 whitespace-nowrap px-5 text-base">
                <Icon name="pin" className="h-5 w-5" />
                {t("hero.ctaSecondary")}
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

      {/* 2. What should we repair? Device cards with pictures */}
      <Suspense fallback={null}>
        <Devices locale={locale} />
      </Suspense>

      <Suspense fallback={null}>
        <Categories locale={locale} />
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

      {/* Shops near you: live map and approved partners */}
      <section aria-labelledby="nearby-heading" className={section}>
        <h2 id="nearby-heading" className="text-3xl font-bold tracking-tight">{t("nearby.heading")}</h2>
        <p className="mt-2 max-w-2xl text-muted">{t("nearby.intro")}</p>
        <div className="mt-6">
          <Suspense fallback={<div className="h-80 rounded-card bg-card" />}>
            <HeroMap locale={locale} />
          </Suspense>
        </div>
      </section>

      <Suspense fallback={null}>
        <FeaturedPartners locale={locale} />
      </Suspense>

      {/* Four service options */}
      <section aria-labelledby="services-heading" className={section}>
        <h2 id="services-heading" className="text-3xl font-bold tracking-tight">
          {t("services.heading")}
        </h2>
        <p className="mt-2 max-w-2xl text-muted">{t("services.intro")}</p>
        <ServiceOptions locale={locale} />
      </section>

      <TasksPromo locale={locale} />

      <ProtectionPromise locale={locale} />
      <PartQuality locale={locale} />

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
      <Suspense fallback={null}>
        <LatestReviews locale={locale} />
      </Suspense>

      <Availability locale={locale} />
      <Rewards locale={locale} />

      <FaqTeaser locale={locale} />

      {/* Closing call to action + 10. Become a repair partner */}
      <div className={`${section} grid gap-6 lg:grid-cols-2`}>
        <section aria-labelledby="final-heading" className="flex flex-col gap-4 rounded-[1.75rem] bg-primary bg-[radial-gradient(circle_at_90%_10%,rgba(255,255,255,0.22),transparent_50%)] p-8 text-white sm:p-12">
          <h2 id="final-heading" className="text-3xl font-bold tracking-tight">{t("finalCta.heading")}</h2>
          <p className="max-w-xl text-lg opacity-90">{t("finalCta.body")}</p>
          <div className="mt-auto flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link href="/devices" className="btn self-start bg-background text-ink hover:bg-secondary-soft">
              {t("finalCta.primary")}
              <Icon name="arrowRight" className="h-5 w-5" />
            </Link>
            <Link href="/contact" className="btn self-start border border-white/70 text-white hover:bg-white/10">
              {t("finalCta.secondary")}
            </Link>
          </div>
        </section>
        <section aria-labelledby="partner-heading" className="flex flex-col gap-4 rounded-[1.75rem] bg-ink bg-[radial-gradient(circle_at_85%_20%,rgba(36,72,216,0.55),transparent_55%)] p-8 text-white sm:p-12">
          <h2 id="partner-heading" className="text-3xl font-bold tracking-tight">
            {t("partner.heading")}
          </h2>
          <p className="max-w-2xl text-lg opacity-90">{t("partner.body")}</p>
          <Link
            href="/become-partner"
            className="btn mt-auto self-start bg-background text-ink hover:bg-secondary-soft"
          >
            {t("partner.cta")}
          </Link>
        </section>
      </div>
    </div>
  );
}

// Post a repair task: for problems without a listed price (task board).
async function TasksPromo({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.tasksPromo" });
  const points = t.raw("points") as string[];
  return (
    <section aria-labelledby="tasks-heading" className={section}>
      <div className="grid gap-6 rounded-[1.75rem] border border-border bg-secondary-soft p-6 sm:p-10 lg:grid-cols-[1.4fr_1fr] lg:items-center">
        <div className="flex flex-col gap-3">
          <p className="eyebrow">{t("eyebrow")}</p>
          <h2 id="tasks-heading" className="text-3xl font-bold tracking-tight">{t("heading")}</h2>
          <p className="max-w-2xl text-lg leading-8 text-muted">{t("body")}</p>
          <Link href="/tasks" className="btn-primary mt-2 self-start">
            <Icon name="pen" className="h-5 w-5" />
            {t("cta")}
          </Link>
        </div>
        <ul className="flex flex-col gap-3">
          {points.map((p) => (
            <li key={p} className="flex items-center gap-3 rounded-card bg-background px-4 py-3 font-semibold text-ink shadow-sm">
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                <Icon name="check" className="h-5 w-5" />
              </span>
              {p}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// Latest written reviews of the featured shops. Real reviews only; when there
// are none yet, an honest note is shown instead.
async function LatestReviews({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home" });
  const partners = (await getFeaturedPartners()) ?? [];
  const lists = await Promise.all(partners.map((p) => getReviews(p.id)));
  const reviews = lists
    .flatMap((list, i) => (list ?? []).map((r) => ({ ...r, shop: partners[i] })))
    .filter((r) => r.comment && r.comment.trim())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);
  const date = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", {
    dateStyle: "medium",
    timeZone: "Europe/Copenhagen",
  });
  return (
    <section aria-labelledby="reviews-heading" className={section}>
      <h2 id="reviews-heading" className="text-3xl font-bold tracking-tight">
        {t("reviews.heading")}
      </h2>
      {reviews.length ? (
        <>
          <p className="mt-2 max-w-2xl text-muted">{t("reviewsLive.intro")}</p>
          <ul className="mt-6 grid gap-4 md:grid-cols-3">
            {reviews.map((r, i) => (
              <li key={i} className="surface flex flex-col gap-3">
                <p className="flex gap-0.5 text-[#b45309]" role="img" aria-label={t("reviewsLive.stars", { rating: r.rating })}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Icon key={n} name="star" className={`h-5 w-5 ${n <= r.rating ? "fill-current" : "opacity-30"}`} />
                  ))}
                </p>
                <blockquote className="leading-7 text-ink">&ldquo;{r.comment}&rdquo;</blockquote>
                <p className="mt-auto text-sm text-muted">
                  <Link href={{ pathname: "/repair-shop", query: { id: r.shop.id } }} className="link">
                    {t("reviewsLive.shop", { name: r.shop.name })}
                  </Link>
                  {" · "}
                  {date.format(new Date(r.createdAt))}
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="mt-6 flex items-start gap-4 rounded-card border border-border p-6">
          <Icon name="star" className="h-6 w-6 shrink-0 text-primary" />
          <p className="text-muted">{t("reviews.empty")}</p>
        </div>
      )}
    </section>
  );
}

async function FaqTeaser({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Faq" });
  return (
    <section aria-labelledby="faq-heading" className={`${section} grid gap-8 lg:grid-cols-[1fr_1.6fr]`}>
      <div className="flex flex-col gap-3">
        <p className="eyebrow">{t("eyebrow")}</p>
        <h2 id="faq-heading" className="text-3xl font-bold tracking-tight">{t("heading")}</h2>
        <p className="text-muted">{t("intro")}</p>
        <Link href="/faq" className="btn-outline mt-2 self-start">{t("more")}</Link>
      </div>
      <FaqList locale={locale} limit={5} />
    </section>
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
      <p className="mt-2 max-w-2xl text-muted">{t("categories.intro")}</p>
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {categories.map((c) => (
          <li key={c.slug}>
            <Link
              href={{ pathname: "/find-repair", query: { category: c.slug } }}
              className="group flex h-full min-h-20 items-center gap-3 rounded-card border border-border bg-background p-4 font-semibold transition-colors hover:border-primary hover:bg-secondary-soft"
            >
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary-soft text-primary group-hover:bg-primary group-hover:text-white">
                <Icon name={CATEGORY_ICON[c.slug] ?? "wrench"} className="h-6 w-6" />
              </span>
              <span className="text-sm leading-5 text-ink">{c.name}</span>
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

const CATEGORY_ICON: Record<string, IconName> = {
  "screen-replacement": "screen",
  "battery-replacement": "battery",
  "charging-port": "plug",
  camera: "camera",
  speaker: "speaker",
  microphone: "mic",
  "back-glass": "backglass",
  "water-damage-inspection": "water",
  "software-troubleshooting": "software",
  "data-recovery-enquiry": "data",
  "other-hardware-repair": "wrench",
};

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
    <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="flex items-center gap-2 font-semibold text-ink">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-success" />
          {t("mapHeading", { count: shops.length })}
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

/** Short trust strip under the hero: only things the platform does today. */
async function TrustBar({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home.trust" });
  const items: { icon: IconName; key: "approved" | "prices" | "approval" | "tracking" }[] = [
    { icon: "shield", key: "approved" },
    { icon: "tag", key: "prices" },
    { icon: "check", key: "approval" },
    { icon: "track", key: "tracking" },
  ];
  return (
    <section aria-label={t("label")} className={`${section} -mt-8 sm:-mt-12`}>
      <ul className="grid gap-x-6 gap-y-4 rounded-card border border-border bg-background px-5 py-5 shadow-[0_10px_30px_-18px_rgba(11,21,48,0.35)] sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
        {items.map((i) => (
          <li key={i.key} className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-primary">
              <Icon name={i.icon} className="h-5 w-5" />
            </span>
            <span>
              <span className="block font-semibold text-ink">{t(`${i.key}.title`)}</span>
              <span className="block text-sm text-muted">{t(`${i.key}.body`)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Right side of the hero: our own model pictures on a soft panel, with two
 * small facts that are always true (shop count from the database).
 */
async function HeroVisual({ locale }: { locale: Locale }) {
  const [groups, partners, t] = await Promise.all([
    getDeviceGroups(locale),
    getFeaturedPartners(),
    getTranslations({ locale, namespace: "Home.hero" }),
  ]);
  const found = groups.flatMap((g) => (g.image ? [{ src: g.image, label: g.label }] : [])).slice(0, 3);
  // Main device in the middle, raised; the others either side.
  const pics = found.length === 3 ? [found[1], found[0], found[2]] : found;
  const main = pics.length === 3 ? 1 : 0;
  const count = partners?.length ?? 0;
  return (
    <div aria-hidden="true" className="relative flex h-80 flex-col justify-between gap-3 overflow-hidden rounded-[1.5rem] bg-gradient-to-br from-[#dfe6ff] via-[#eef2fe] to-background p-4 sm:h-[26rem] sm:p-6">
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/15 blur-3xl" />
      <div className="relative z-10 flex items-center gap-3 self-start rounded-full bg-background py-1.5 pl-1.5 pr-4 text-ink shadow-lg ring-1 ring-black/5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white">
          <Icon name="shield" className="h-4 w-4" />
        </span>
        <span className="text-sm font-bold">{count ? t("chipShops", { count }) : t("chipShopsNone")}</span>
      </div>
      {pics.length ? (
        <div className="relative z-10 flex flex-1 items-center justify-center gap-3 sm:gap-4">
          {pics.map((p, i) => (
            <div
              key={p.src}
              className={`flex flex-col items-center rounded-2xl bg-white p-2.5 shadow-[0_18px_40px_-18px_rgba(11,21,48,0.45)] ring-1 ring-black/5 sm:p-3 ${
                i === main ? "w-[36%] max-w-44" : "w-[28%] max-w-36 translate-y-3"
              }`}
            >
              <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.src} alt="" className="max-h-full max-w-full object-contain mix-blend-multiply" />
              </div>
              <span className="mt-1.5 text-xs font-semibold text-ink sm:text-sm">{p.label}</span>
            </div>
          ))}
        </div>
      ) : (
        <span className="relative z-10 flex flex-1 items-center justify-center text-primary/40">
          <Icon name="wrench" className="h-32 w-32" />
        </span>
      )}
      <div className="relative z-10 flex items-center gap-3 self-end rounded-full bg-background py-1.5 pl-1.5 pr-4 text-ink shadow-lg ring-1 ring-black/5">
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

/** "Which device needs fixing?" cards plus popular repair links. */
async function Devices({ locale }: { locale: Locale }) {
  const [groups, categories, t] = await Promise.all([
    getDeviceGroups(locale),
    getCategories(locale),
    getTranslations({ locale, namespace: "Home.devices" }),
  ]);
  if (!groups.length) return null;
  const wanted = ["screen-replacement", "battery-replacement", "charging-port", "back-glass"];
  const cats = wanted.flatMap((slug) => categories?.find((c) => c.slug === slug) ?? []);
  const popular = groups.slice(0, 3).flatMap((g) =>
    cats.map((c) => ({ key: `${g.key}-${c.slug}`, label: t("popularItem", { repair: c.name, device: g.label }), brand: g.brand, category: c.slug })),
  );
  return (
    <section aria-labelledby="devices-heading" className={section}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="devices-heading" className="text-3xl font-bold tracking-tight sm:text-4xl">{t("heading")}</h2>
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
