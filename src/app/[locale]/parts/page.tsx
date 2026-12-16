import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { formatKr } from "@/lib/partners/services";
import { createClient } from "@/lib/supabase/server";

// Spare parts shop: MobileSentrix parts copied by the admin's sync, priced by
// the database (supplier price x rate x markup x VAT). "Coming soon" until
// an admin has connected MobileSentrix and switched the shop on.

export async function generateMetadata({ params }: PageProps<"/[locale]/parts">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Parts" });
  return { title: t("title"), description: t("intro") };
}

export default async function PartsPage({ params, searchParams }: PageProps<"/[locale]/parts">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Parts" });
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6 sm:py-12">
      <h1 className="page-title">{t("title")}</h1>
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Shop locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

type Row = { id: string; sku: string | null; name: string; model: string | null; image_url: string | null; in_stock: boolean; price_ore: number; price_ex_vat_ore: number; trade: boolean; total_count: number };
const PER = 24;

async function Shop({ locale, searchParams }: { locale: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const cat = typeof sp.cat === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(sp.cat) ? sp.cat : "";
  const page = Math.max(1, Math.min(500, Number(sp.page) || 1));
  const type = typeof sp.type === "string" && (TYPES as readonly string[]).includes(sp.type) ? sp.type : "";
  const supabase = await createClient();
  const { data: pub } = await supabase.rpc("parts_shop_public");
  const shop = (pub as { ready: boolean }[] | null)?.[0];
  if (!shop?.ready) {
    return (
      <div className="surface flex flex-col gap-2 p-6">
        <p className="text-xl font-semibold">{t("soon")}</p>
        <p className="text-muted">{t("soonText")}</p>
      </div>
    );
  }
  const { data: own } = await supabase.from("parts_shop_settings").select("enabled").maybeSingle();
  const preview = own !== null && own.enabled === false;
  const info = shop as unknown as { pickup_enabled: boolean; shipping_enabled: boolean; shipping_ore: number; seller_name: string | null };
  const [counts, rows] = await Promise.all([
    allCategoryCounts(supabase),
    supabase.rpc("parts_catalog", { p_q: q || null, p_category: cat || null, p_limit: PER, p_offset: (page - 1) * PER, p_type: type || null }),
  ]);
  // Only categories that hold parts for sale, with how many (read via RPC:
  // customers can't read unticked parent/child categories directly).
  const categories = counts;
  const byId = new Map(categories.map((c) => [c.id, c]));
  const kids = (id: string | null) => categories.filter((c) => (id ? c.parent_id === id : !c.parent_id || !byId.has(c.parent_id)));
  const roots = kids(null);
  // Devices: the brands inside the biggest group (e.g. Replacement Parts > Apple, Samsung).
  const main = roots.reduce<Cat | undefined>((a, c) => (!a || c.n > a.n ? c : a), undefined);
  const tabId = typeof sp.tab === "string" && roots.some((c) => c.id === sp.tab) ? sp.tab : main?.id;
  const tabKids = tabId ? kids(tabId) : [];
  const current = cat ? byId.get(cat) : undefined;
  const children = cat ? kids(cat) : [];
  const siblings = current ? kids(current.parent_id && byId.has(current.parent_id) ? current.parent_id : null) : [];
  const parentCat = current?.parent_id ? byId.get(current.parent_id) : undefined;
  const trail: { id: string; name: string }[] = [];
  for (let c = current; c && trail.length < 6; c = c.parent_id ? byId.get(c.parent_id) : undefined) trail.unshift(c);
  const tools = roots.find((c) => /tool|supplie|værktøj/i.test(c.name));
  const items = (rows.data ?? []) as Row[];
  const total = items[0]?.total_count ?? 0;
  const landing = !q && !cat && !type && page === 1;
  const chip = "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition hover:-translate-y-0.5 hover:shadow-sm";
  const delivery = info.shipping_enabled
    ? info.pickup_enabled ? t("land.deliveryBoth", { price: formatKr(info.shipping_ore, locale) }) : t("land.deliveryShip", { price: formatKr(info.shipping_ore, locale) })
    : t("land.deliveryPickup", { shop: info.seller_name ?? "" });
  const cardLink = "inline-flex items-center gap-2 font-semibold";
  return (
    <>
      {preview ? <p role="status" className="alert-warning">{t("preview")}</p> : null}
      {landing ? (
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <a href="#parts-latest"
            className="group relative overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-[#0b1530] via-[#1d3aa8] to-[#3b5cf0] p-6 text-white shadow-sm transition hover:shadow-lg sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">{t("land.newEyebrow")}</p>
            <p className="mt-3 max-w-md font-display text-2xl font-semibold sm:text-3xl">{t("land.newTitle")}</p>
            <p className="mt-3 max-w-md text-white/85">{t("intro")}</p>
            <span className={`${cardLink} mt-6`}>{t("land.newCta")} <Arrow /></span>
            <Sparkle />
          </a>
          {tools ? (
            <Link href={{ pathname: "/parts", query: { cat: tools.id } }}
              className="group relative overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-[#eef3ff] to-[#d9e5ff] p-6 text-[#0b1530] shadow-sm transition hover:shadow-lg sm:p-8">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0b1530]/60">{t("land.toolsEyebrow")}</p>
              <p className="mt-3 font-display text-2xl font-semibold">{t("land.toolsTitle")}</p>
              <p className="mt-3">{t("land.toolsText")}</p>
              <span className={`${cardLink} mt-6`}>{t("land.toolsCta")} <Arrow /></span>
            </Link>
          ) : (
            <div className="rounded-[1.25rem] bg-gradient-to-br from-[#eef3ff] to-[#d9e5ff] p-6 text-[#0b1530] shadow-sm sm:p-8">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0b1530]/60">{t("land.tradeEyebrow")}</p>
              <p className="mt-3 font-display text-2xl font-semibold">{t("land.tradeTitle")}</p>
              <p className="mt-3">{t("land.tradeText")}</p>
              <Link href="/become-partner" className={`${cardLink} mt-6`}>{t("land.tradeCta")} <Arrow /></Link>
            </div>
          )}
        </div>
      ) : null}
      {items[0]?.trade ? <p className="alert-info">{t("tradeNote")}</p> : null}
      <form method="get" role="search" className="flex max-w-2xl gap-2">
        {cat ? <input type="hidden" name="cat" value={cat} /> : null}
        {type ? <input type="hidden" name="type" value={type} /> : null}
        <label className="sr-only" htmlFor="parts-q">{t("search")}</label>
        <input id="parts-q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} className="field flex-1" />
        <button type="submit" className="btn-primary">{t("search")}</button>
      </form>
      {landing && roots.length ? (
        <section id="browse" aria-labelledby="parts-brands" className="surface flex scroll-mt-24 flex-col gap-4 p-5 sm:p-6">
          <div>
            <h2 id="parts-brands" className="font-display text-2xl font-semibold">{t("land.deviceTitle")}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">{t("land.deviceText")}</p>
          </div>
          <nav aria-label={t("categories")} className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border">
            {roots.map((c) => (
              <Link key={c.id} href={{ pathname: "/parts", query: { tab: c.id }, hash: "browse" }} aria-current={c.id === tabId ? "page" : undefined}
                className={`-mb-px border-b-[3px] pb-2 text-sm font-semibold transition-colors ${c.id === tabId ? "border-primary text-ink" : "border-transparent text-muted hover:text-primary"}`}>
                {c.name}
              </Link>
            ))}
          </nav>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3 lg:grid-cols-4">
            {tabKids.map((c, i) => (
              <li key={c.id}>
                <Link href={{ pathname: "/parts", query: { cat: c.id } }} className="group flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-primary/5 hover:text-primary">
                  <span className="flex items-center gap-2"><span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOTS[i % DOTS.length]}`} />{c.name}</span>
                  <span className="text-xs text-muted">{c.n}</span>
                </Link>
              </li>
            ))}
          </ul>
          {tabId ? <Link href={{ pathname: "/parts", query: { cat: tabId } }} className="link w-fit text-sm font-semibold">{t("land.viewAll")}</Link> : null}
        </section>
      ) : null}
      {landing ? (
        <ul className="grid gap-3 md:grid-cols-3">
          <InfoCard icon="search" title={t("land.findTitle")} text={t("land.findText")} />
          <InfoCard icon="truck" title={t("land.deliveryTitle")} text={delivery} />
          <InfoCard icon="shield" title={t("land.returnsTitle")} text={t("land.returnsText")} href="/terms" />
        </ul>
      ) : null}
      {trail.length ? (
        <nav aria-label={t("categories")} className="flex flex-wrap items-center gap-2 text-sm">
          <Link href="/parts" className="link">{t("title")}</Link>
          {trail.map((c) => (
            <span key={c.id} className="flex items-center gap-2"><span aria-hidden className="text-primary">›</span>
              {c.id === cat ? <span className="font-semibold">{c.name}</span> : <Link href={{ pathname: "/parts", query: { cat: c.id } }} className="link">{c.name}</Link>}
            </span>
          ))}
        </nav>
      ) : null}
      {!landing && !cat && roots.length ? (
        <nav aria-label={t("subcategories")} className="flex flex-wrap gap-2">
          {roots.map((c, i) => (
            <Link key={c.id} href={{ pathname: "/parts", query: { cat: c.id, ...(q ? { q } : {}) } }} className={`${chip} ${PILLS[i % PILLS.length]}`}>
              {c.name} <span className="text-xs opacity-70">{c.n}</span></Link>
          ))}
        </nav>
      ) : null}
      {current ? (
        <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
          <nav aria-label={t("subcategories")} className="sticky top-24 hidden max-h-[75vh] self-start flex-col gap-0.5 overflow-y-auto rounded-[1.25rem] bg-[#0b1530] p-3 text-white lg:flex">
            {parentCat ? <Link href={{ pathname: "/parts", query: { cat: parentCat.id } }} className="mb-1 border-b border-white/15 px-3 pb-2 text-sm font-semibold">‹ {parentCat.name}</Link> : null}
            {siblings.map((c) => (
              <Link key={c.id} href={{ pathname: "/parts", query: { cat: c.id } }} aria-current={c.id === cat ? "page" : undefined}
                className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors ${c.id === cat ? "bg-white/15 font-semibold" : "text-white/85 hover:bg-white/10"}`}>
                <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full border ${c.id === cat ? "border-emerald-400 bg-emerald-400" : "border-white/60"}`} />{c.name}</Link>
            ))}
          </nav>
          <div className="flex min-w-0 flex-col gap-4">
            <h2 className="font-display text-2xl font-semibold">{current.name}</h2>
            <nav aria-label={t("types.label")} className="flex flex-wrap gap-2">
              {(["", ...TYPES] as const).map((k, i) => (
                <Link key={k || "all"} href={{ pathname: "/parts", query: { cat: current.id, ...(k ? { type: k } : {}), ...(q ? { q } : {}) } }} aria-current={type === k ? "page" : undefined}
                  className={`${chip} ${type === k ? "border-primary bg-primary text-white" : PILLS[i % PILLS.length]}`}>{t(`types.${k || "all"}`)}</Link>
              ))}
            </nav>
            {children.length ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {children.map((c) => (
                  <li key={c.id}>
                    <Link href={{ pathname: "/parts", query: { cat: c.id } }} className="surface flex h-full flex-col items-center gap-2 p-4 text-center transition hover:border-primary hover:shadow-md">
                      {c.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.image_url} alt="" loading="lazy" decoding="async" className="h-36 w-full max-w-40 object-contain" />
                      ) : <div className="surface-muted h-36 w-full max-w-40" aria-hidden />}
                      <span className="font-semibold leading-snug">{c.name}</span>
                      <span className="text-xs text-muted">{t("count", { count: c.n })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            <ProductGrid items={items} total={total} locale={locale} t={t} />
          </div>
        </div>
      ) : (
        <>
      {landing ? <h2 id="parts-latest" className="scroll-mt-24 font-display text-2xl font-semibold">{t("land.latest")}</h2> : null}
          <ProductGrid items={items} total={total} locale={locale} t={t} />
        </>
      )}
      <div className="flex gap-3">
        {page > 1 ? <Link href={{ pathname: "/parts", query: { ...(q ? { q } : {}), ...(cat ? { cat } : {}), ...(type ? { type } : {}), page: String(page - 1) } }} className="btn-outline">{t("prev")}</Link> : null}
        {page * PER < total ? <Link href={{ pathname: "/parts", query: { ...(q ? { q } : {}), ...(cat ? { cat } : {}), ...(type ? { type } : {}), page: String(page + 1) } }} className="btn-outline">{t("next")}</Link> : null}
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

const TYPES = ["screen", "battery", "back", "camera", "charging", "small"] as const;

type Cat = { id: string; name: string; parent_id: string | null; n: number; image_url: string | null };

/** Every category with parts for sale (the API returns at most 1,000 rows a call). */
async function allCategoryCounts(supabase: Awaited<ReturnType<typeof createClient>>): Promise<Cat[]> {
  const out: Cat[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await supabase.rpc("parts_category_counts").range(from, from + 999);
    const rows = (data ?? []) as { id: string; name: string; parent_id: string | null; products: number; image_url: string | null }[];
    for (const r of rows) out.push({ id: r.id, name: r.name, parent_id: r.parent_id, n: Number(r.products), image_url: r.image_url });
    if (rows.length < 1000) break;
  }
  return out;
}

function ProductGrid({ items, total, locale, t }: { items: Row[]; total: number; locale: Locale; t: Awaited<ReturnType<typeof getTranslations<"Parts">>> }) {
  return (
    <>
      <p className="text-sm text-muted" role="status">{t("count", { count: total })}</p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {items.map((p) => (
          <li key={p.id} className="surface flex flex-col gap-2 p-3 transition hover:border-primary hover:shadow-md">
            {p.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.image_url} alt="" loading="lazy" decoding="async" className="mx-auto h-40 w-full max-w-40 rounded-lg bg-white object-contain" />
            ) : <div className="surface-muted mx-auto h-40 w-full max-w-40" aria-hidden />}
            <p className="line-clamp-3 text-sm font-semibold leading-snug" title={p.name}>{p.name}</p>
            {p.sku ? <p className="truncate text-xs text-muted">{t("sku")}: {p.sku}</p> : null}
            <p className="mt-auto text-base font-bold text-primary">{p.trade ? <>{formatKr(p.price_ex_vat_ore, locale)} <span className="text-sm font-normal text-muted">{t("exVat")}</span></> : formatKr(p.price_ore, locale)}</p>
            <p className={p.in_stock ? "badge-success w-fit" : "badge-neutral w-fit"}>{p.in_stock ? t("inStock") : t("outOfStock")}</p>
            {p.in_stock ? (
              <Link href={{ pathname: "/parts/order", query: { product: p.id } }} className="btn-primary min-h-9 py-1.5 text-sm">{t("buy")}</Link>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

// Colours for device tiles and category chips (cycled).
const DOTS = ["bg-blue-500", "bg-violet-500", "bg-emerald-500", "bg-orange-500", "bg-sky-500", "bg-rose-500"];
const PILLS = ["border-blue-200 bg-blue-50 text-blue-800", "border-violet-200 bg-violet-50 text-violet-800", "border-emerald-200 bg-emerald-50 text-emerald-800", "border-orange-200 bg-orange-50 text-orange-800", "border-sky-200 bg-sky-50 text-sky-800", "border-rose-200 bg-rose-50 text-rose-800"];

function Arrow() {
  return <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0 transition group-hover:translate-x-1" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

function Sparkle() {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className="pointer-events-none absolute right-8 top-8 hidden h-28 w-28 text-white/50 sm:block" fill="none" stroke="currentColor" strokeWidth="2">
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
      {href ? <Link href={href} className="surface flex h-full gap-4 p-5 transition hover:border-primary hover:shadow-md">{body}</Link>
        : <div className="surface flex h-full gap-4 p-5">{body}</div>}
    </li>
  );
}
