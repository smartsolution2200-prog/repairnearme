import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { isPartsShopPublished } from "@/lib/site-settings";
import { pageAddress } from "@/lib/seo";
import { toLocale } from "@/lib/auth/redirects";
import { formatKr } from "@/lib/partners/services";
import { createClient } from "@/lib/supabase/server";
import { isAccessoryCategory, isAccessorySku, localNames } from "@/lib/parts/accessories";
import { categorySearchName } from "@/lib/parts/category-name";
import { getCategoryTrail, getIndexableCategories } from "@/lib/parts/search-pages";
import { toPartType } from "@/lib/parts/part-types";
import { AddToCart, CartLink } from "./Cart";
import { CategoryView } from "./CategoryView";
import { InstantSearch } from "./InstantSearch";
import { PartAdmin, partOverrides } from "./PartAdmin";
import { type Cat, PictureTile, stockLabel } from "./ui";
import Icon from "@/components/site/Icon";

// Spare parts shop: MobileSentrix parts copied by the admin's sync, priced by
// the database (supplier price x rate x markup x VAT). "Coming soon" until
// an admin has connected MobileSentrix and switched the shop on.

const toCategoryId = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : "");
const toPage = (v: unknown) => Math.max(1, Math.min(500, Math.floor(Number(v)) || 1));

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/parts">): Promise<Metadata> {
  const locale = toLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Parts" });
  const closed: Metadata = { title: t("title"), description: t("intro"), ...pageAddress(locale, "/parts"), robots: { index: false } };
  // Search engines wait until the shop is open.
  if (!(await isPartsShopPublished())) return closed;
  const sp = await searchParams;
  const cat = toCategoryId(sp.cat);
  const page = sp.type ? 1 : toPage(sp.page); // a part-type filter belongs to its category page
  const paged = (title: string) => (page > 1 ? t("metaPage", { title, page }) : title);
  // Search results are not pages of their own.
  const robots = sp.q ? { robots: { index: false } } : {};
  if (!cat) {
    return { title: paged(t("title")), description: t("intro"), ...pageAddress(locale, `/parts${page > 1 ? `?page=${page}` : ""}`), ...robots };
  }
  const [trail, listed] = await Promise.all([getCategoryTrail(cat), getIndexableCategories()]);
  if (!trail.length) return closed;
  const name = categorySearchName(localNames(trail, locale));
  return {
    title: paged(isAccessoryCategory(cat) ? name : t("cat.title", { name })),
    description: t(isAccessoryCategory(cat) ? "cat.accessoriesDescription" : "cat.metaDescription", { name }),
    ...pageAddress(locale, `/parts?cat=${cat}${page > 1 ? `&page=${page}` : ""}`),
    // Categories without parts stay out of the search results.
    ...(listed && !listed.includes(cat) ? { robots: { index: false } } : robots),
  };
}

export default async function PartsPage({ params, searchParams }: PageProps<"/[locale]/parts">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Parts" });
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Shop locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

type Row = { id: string; sku: string | null; name: string; model: string | null; image_url: string | null; in_stock: boolean; quantity: number | null; price_ore: number; price_ex_vat_ore: number; trade: boolean; total_count: number };
const PER = 24;

async function Shop({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const cat = toCategoryId(sp.cat);
  const page = toPage(sp.page);
  const supabase = await createClient();
  const [{ data: pub }, { data: own }] = await Promise.all([
    supabase.rpc("parts_shop_public"),
    supabase.from("parts_shop_settings").select("enabled").maybeSingle(),
  ]);
  const shop = (pub as { ready: boolean }[] | null)?.[0];
  if (!shop?.ready) {
    return (
      <>
        <h1 className="page-title">{t("title")}</h1>
        <div className="surface flex flex-col gap-2 p-6">
          <p className="text-xl font-semibold">{t("soon")}</p>
          <p className="text-muted">{t("soonText")}</p>
        </div>
      </>
    );
  }
  const preview = own !== null && own.enabled === false;
  const info = shop as unknown as { pickup_enabled: boolean; shipping_enabled: boolean; shipping_ore: number; seller_name: string | null; free_shipping_from_ore: number | null };
  // "Free shipping over X kr" (the limit is set in EUR on /admin/parts; the database gives it in kr).
  const freeNote = info.shipping_enabled && info.free_shipping_from_ore ? t("freeShippingOver", { amount: formatKr(info.free_shipping_from_ore, locale) }) : null;
  // The category menu (group -> brand -> series -> model) comes level by level
  // from database functions: customers may not read unticked parents directly.
  const level = async (parent: string | null) => localNames(((await supabase.rpc("parts_browse_level", { p_parent: parent })).data ?? []) as Cat[], locale);
  if (cat) {
    return (
      <>
        <Header title={t(isAccessoryCategory(cat) ? "shopTitle" : "title")} cart={t("cart")} free={freeNote} inCategory />
        {preview ? <p role="status" className="alert-warning">{t("preview")}</p> : null}
        <CategoryView locale={locale} cat={cat} q={q} type={toPartType(sp.type)} page={page} />
      </>
    );
  }
  const [groups, rows] = await Promise.all([
    level(null),
    supabase.rpc("parts_catalog", { p_q: q || null, p_category: null, p_limit: PER, p_offset: (page - 1) * PER }),
  ]);
  const tabs = groups.filter((g) => g.children > 0);
  const deviceRoot = tabs.find((g) => /replacement|reservedel/i.test(g.name)) ?? tabs[0];
  const tab = tabs.find((g) => g.id === toCategoryId(sp.g)) ?? deviceRoot;
  const tabItems = tab ? await level(tab.id) : [];
  const tools = groups.find((c) => /tool|supplie|værktøj/i.test(c.name));
  const items = (rows.data ?? []) as Row[];
  const total = items[0]?.total_count ?? 0;
  const admin = await partOverrides(own ? items.map((p) => p.id) : []);
  const landing = !q && !cat && page === 1;
  const delivery = info.shipping_enabled
    ? info.pickup_enabled ? t("land.deliveryBoth", { price: formatKr(info.shipping_ore, locale) }) : t("land.deliveryShip", { price: formatKr(info.shipping_ore, locale) })
    : t("land.deliveryPickup", { shop: info.seller_name ?? "" });
  const cardLink = "inline-flex items-center gap-2 font-semibold";
  return (
    <>
      <Header title={t("title")} cart={t("cart")} free={freeNote} />
      {preview ? <p role="status" className="alert-warning">{t("preview")}</p> : null}
      {landing ? (
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <a href="#parts-latest"
            className="group relative overflow-hidden rounded-card bg-gradient-to-br from-ink via-[#6b1f3f] to-primary p-6 text-white transition-colors hover:from-[#1f1c1c] sm:p-7">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">{t("land.newEyebrow")}</p>
            <p className="mt-3 max-w-md font-display text-2xl font-semibold sm:text-3xl">{t("land.newTitle")}</p>
            <p className="mt-3 max-w-md text-white/85">{t("intro")}</p>
            <span className={`${cardLink} mt-6`}>{t("land.newCta")} <Arrow /></span>
            <Sparkle />
          </a>
          {tools ? (
            <Link href={{ pathname: "/parts", query: { cat: tools.id } }}
              className="group relative overflow-hidden rounded-card bg-gradient-to-br from-sky-soft to-[#c7ebf6] p-6 text-ink transition-colors hover:to-[#a9e1f1] sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink/60">{t("land.toolsEyebrow")}</p>
              <p className="mt-2 font-display text-2xl font-semibold">{t("land.toolsTitle")}</p>
              <p className="mt-3">{t("land.toolsText")}</p>
              <span className={`${cardLink} mt-6`}>{t("land.toolsCta")} <Arrow /></span>
            </Link>
          ) : (
            <div className="rounded-card bg-gradient-to-br from-sky-soft to-[#c7ebf6] p-6 text-ink sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink/60">{t("land.tradeEyebrow")}</p>
              <p className="mt-2 font-display text-2xl font-semibold">{t("land.tradeTitle")}</p>
              <p className="mt-3">{t("land.tradeText")}</p>
              <Link href="/become-partner" className={`${cardLink} mt-6`}>{t("land.tradeCta")} <Arrow /></Link>
            </div>
          )}
        </div>
      ) : null}
      {items[0]?.trade ? <p className="alert-info">{t("tradeNote")}</p> : null}
      <InstantSearch id="parts-q" defaultValue={q} placeholder={t("searchPlaceholder")} label={t("search")} button={t("search")} />
      {landing && tabs.length ? (
        <section aria-labelledby="parts-brands" className="flex flex-col gap-4">
          <div>
            <h2 id="parts-brands" className="font-display text-xl font-semibold sm:text-2xl">{t("land.deviceTitle")}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">{t("land.deviceText")}</p>
          </div>
          <div className="surface flex flex-col gap-5 p-4 sm:p-6">
            <nav aria-label={t("categories")} className="-mx-1 flex gap-1 overflow-x-auto border-b border-border pb-px">
              {tabs.map((g) => (
                <Link key={g.id} href={{ pathname: "/parts", query: { g: g.id }, hash: "parts-brands" }} aria-current={g.id === tab?.id ? "page" : undefined}
                  className={`shrink-0 whitespace-nowrap border-b-[3px] px-3 py-2.5 text-sm font-semibold transition-colors ${g.id === tab?.id ? "border-primary text-ink" : "border-transparent text-muted hover:text-ink"}`}>
                  {g.name}
                </Link>
              ))}
            </nav>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {tabItems.map((c, i) => <li key={c.id}><PictureTile c={c} i={i} href={{ pathname: "/parts", query: { cat: c.id } }} /></li>)}
            </ul>
          </div>
        </section>
      ) : null}
      {landing ? (
        <ul className="grid gap-3 md:grid-cols-3">
          <InfoCard icon="search" title={t("land.findTitle")} text={t("land.findText")} />
          <InfoCard icon="truck" title={t("land.deliveryTitle")} text={delivery} />
          <InfoCard icon="shield" title={t("land.returnsTitle")} text={t("land.returnsText")} href="/terms" />
        </ul>
      ) : null}
      {landing ? <h2 id="parts-latest" className="scroll-mt-24 font-display text-2xl font-semibold">{t("land.latest")}</h2> : null}
      <p className="text-sm text-muted" role="status">{t("count", { count: total })}</p>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {items.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 transition-colors hover:border-primary">
            <div className={`flex flex-1 flex-col gap-2 ${admin.byId.get(p.id)?.hidden ? "opacity-50" : ""}`}>
            <Link href={`/parts/item/${p.id}`} tabIndex={-1} aria-hidden className="block">
              {p.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.image_url} alt="" loading="lazy" decoding="async" width={160} height={160} className="mx-auto aspect-square w-full max-w-40 rounded-lg bg-white object-contain" />
            ) : <div className="mx-auto aspect-square w-full max-w-40 rounded-lg bg-card" aria-hidden />}
              </Link>
            <p className="line-clamp-3 text-sm font-semibold leading-snug" title={p.name}><Link href={`/parts/item/${p.id}`} className="hover:text-primary hover:underline">{p.name}</Link></p>
            {p.sku ? <p className="text-xs text-muted">{t("sku")}: {p.sku}</p> : null}
            <p className="mt-auto text-base font-bold">{p.trade ? <>{formatKr(p.price_ex_vat_ore, locale)} <span className="text-sm font-normal text-muted">{t("exVat")}</span></> : formatKr(p.price_ore, locale)}</p>
            <p className={p.in_stock && !isAccessorySku(p.sku) ? "badge-success w-fit" : "badge-neutral w-fit"}>{stockLabel(p, t)}</p>
            </div>
            {p.in_stock && !admin.byId.get(p.id)?.hidden ? (
              <AddToCart id={p.id} max={p.quantity || 20} labels={{ add: t("addToCart"), inCart: t.raw("inCart") as string, qty: t("qty"), less: t("less"), more: t("more") }} />
            ) : null}
            {admin.byId.has(p.id) ? <PartAdmin o={admin.byId.get(p.id)!} locale={locale} vatBp={admin.vatBp} /> : null}
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        {page > 1 ? <Link href={{ pathname: "/parts", query: { ...(q ? { q } : {}), ...(cat ? { cat } : {}), page: String(page - 1) } }} className="btn-outline">{t("prev")}</Link> : null}
        {page * PER < total ? <Link href={{ pathname: "/parts", query: { ...(q ? { q } : {}), ...(cat ? { cat } : {}), page: String(page + 1) } }} className="btn-outline">{t("next")}</Link> : null}
      </div>
      {landing ? (
        <section aria-labelledby="parts-faq" className="surface flex flex-col gap-1 p-6 sm:p-8">
          <h2 id="parts-faq" className="font-display text-2xl font-semibold">{t("land.faqTitle")}</h2>
          <p className="mb-3 text-muted">{delivery}</p>
          {(["pay", "battery", "returns"] as const).map((k) => (
            <details key={k} className="group border-t border-border py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {t(`land.faq.${k}Q`)}
                <span aria-hidden className="text-xl text-primary transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-muted">{t(`land.faq.${k}A`)}</p>
            </details>
          ))}
          <Link href="/support" className="link mt-3 w-fit font-semibold">{t("land.ask")}</Link>
        </section>
      ) : null}
    </>
  );
}

function Arrow() {
  return <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0 transition group-hover:translate-x-1" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

function Sparkle() {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className="pointer-events-none absolute right-6 top-6 hidden h-20 w-20 text-white/50 sm:block" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M50 12l9 27h28l-23 17 9 28-23-17-23 17 9-28-23-17h28z" /><path d="M86 8v12M80 14h12M10 80v10M5 85h10" />
    </svg>
  );
}

const ICONS = {
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  truck: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></>,
  shield: <><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></>,
};

function InfoCard({ icon, title, text, href }: { icon: keyof typeof ICONS; title: string; text: string; href?: "/terms" }) {
  const body = (
    <>
      <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-primary" fill="none" stroke="currentColor" strokeWidth="1.8">{ICONS[icon]}</svg>
      <span className="flex flex-col gap-1"><span className="font-semibold">{title}</span><span className="text-sm text-muted">{text}</span></span>
    </>
  );
  return (
    <li>
      {href ? <Link href={href} className="surface flex h-full gap-3 p-4 transition-colors hover:border-primary">{body}</Link>
        : <div className="surface flex h-full gap-3 p-4">{body}</div>}
    </li>
  );
}


/** Page title with the cart button (only once the shop is open). */
function Header({ title, cart, free, inCategory }: { title: string; cart: string; free: string | null; inCategory?: boolean }) {
  // On a category page the category name is the main heading.
  const Title = inCategory ? "p" : "h1";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Title className="page-title">{title}</Title>
      <div className="flex flex-wrap items-center gap-3">
        {free ? <p className="inline-flex items-center gap-1.5 rounded-full bg-[#15803d]/10 px-3 py-1 text-sm font-semibold text-[#15803d]"><Icon name="truck" className="h-4 w-4" />{free}</p> : null}
        <CartLink label={cart} />
      </div>
    </div>
  );
}
