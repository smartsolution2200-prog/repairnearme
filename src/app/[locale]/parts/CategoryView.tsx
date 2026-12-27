import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatKr } from "@/lib/partners/services";
import { isAccessoryCategory, isAccessorySku, localNames } from "@/lib/parts/accessories";
import { PART_TYPES, type PartType, partQuality } from "@/lib/parts/part-types";
import { structuredData } from "@/lib/seo";
import { siteBaseUrl } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { AddToCart } from "./Cart";
import { type ModelGroup, ModelSearch } from "./ModelSearch";
import { InstantSearch } from "./InstantSearch";
import { PartAdmin, partOverrides } from "./PartAdmin";
import { type Cat, PictureTile, stockLabel } from "./ui";

// One category of the parts shop (a brand, series or model): the brand and
// its models in a side panel, the way down as removable chips, part-type
// chips with counts, a search inside the results and the parts.

type Row = { id: string; sku: string | null; name: string; model: string | null; image_url: string | null; in_stock: boolean; quantity: number | null; price_ore: number; price_ex_vat_ore: number; trade: boolean; total_count: number };
const PER = 24;
const TYPES = Object.keys(PART_TYPES) as PartType[];

export async function CategoryView({ locale, cat, q, type, page }: { locale: Locale; cat: string; q: string; type: PartType | null; page: number }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const supabase = await createClient();
  const level = async (parent: string | null) => localNames(((await supabase.rpc("parts_browse_level", { p_parent: parent })).data ?? []) as Cat[], locale);
  const trail = localNames(((await supabase.rpc("parts_browse_trail", { p_id: cat })).data ?? []) as Cat[], locale);
  const accessories = isAccessoryCategory(cat); // no brands, models or part types
  const current = trail.find((c) => c.id === cat);
  if (!current) {
    return (
      <div className="surface flex flex-col gap-3 p-6">
        <p className="text-lg font-semibold">{t("cat.missing")}</p>
        <Link href="/parts" className="btn-primary w-fit">{t("cat.back")}</Link>
      </div>
    );
  }
  const [group, brand, series] = [trail[0], trail[1], trail[2]];
  const catalog = (any: readonly string[] | null, limit: number, offset: number) =>
    supabase.rpc("parts_catalog_filtered", { p_q: q || null, p_category: cat, p_any: any ? [...any] : null, p_limit: limit, p_offset: offset });
  const [groups, brands, seriesList, children, rows, counts] = await Promise.all([
    level(null),
    group ? level(group.id) : Promise.resolve([] as Cat[]),
    brand ? level(brand.id) : Promise.resolve([] as Cat[]),
    level(accessories && brand ? brand.parent_id : cat),
    catalog(type ? PART_TYPES[type] : null, PER, (page - 1) * PER),
    Promise.all((accessories ? [] : TYPES).map(async (k) => [k, ((await catalog(PART_TYPES[k], 1, 0)).data as Row[] | null)?.[0]?.total_count ?? 0] as const)),
  ]);
  const items = (rows.data ?? []) as Row[];
  const total = items[0]?.total_count ?? 0;
  const admin = await partOverrides(items.map((p) => p.id));
  const pages = Math.max(1, Math.ceil(total / PER));
  const typeCount = new Map(counts);
  // Side panel: every series of the brand with its models; a series without
  // models stands as its own single entry.
  const panel: ModelGroup[] = (await Promise.all(seriesList.slice(0, 40).map(async (s) => ({
    id: s.id,
    name: s.name,
    items: (s.children ? await level(s.id) : [s]).map((m) => ({ id: m.id, name: m.name })),
  })))).filter((g) => g.items.length);
  const keep = (extra: Record<string, string | undefined>) =>
    Object.fromEntries(Object.entries({ cat, q: q || undefined, type: type ?? undefined, ...extra }).filter(([, v]) => v)) as Record<string, string>;
  const path = trail.filter((c) => c.depth >= 1);
  const crumbs = [{ name: t("title"), href: "/parts" }, ...path.map((c) => ({ name: c.name, href: `/parts?cat=${c.id}` }))]
    .map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: `${siteBaseUrl()}/${locale}${c.href}` }));

  return (
    <div className="grid gap-8 lg:grid-cols-[17rem_1fr]">
      <aside className="flex flex-col gap-5">
        {groups.length ? (
          <nav aria-label={t("categories")} className="flex flex-wrap gap-x-5 gap-y-1 text-base font-semibold">
            {groups.map((g) => (
              <Link key={g.id} href={{ pathname: "/parts", query: { cat: g.id } }} aria-current={g.id === group?.id ? "page" : undefined}
                className={`border-b-[3px] pb-1.5 transition-colors ${g.id === group?.id ? "border-primary text-ink" : "border-transparent text-ink/80 hover:text-ink"}`}>{g.name}</Link>
            ))}
          </nav>
        ) : null}
        {brands.length && !accessories ? (
          <div className="flex flex-col gap-2">
            <p className="text-base text-ink/80">{t("cat.brand")}</p>
            <details className="group relative">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between rounded-full bg-ink px-5 font-semibold text-white [&::-webkit-details-marker]:hidden">
                {brand?.name ?? t("cat.pickBrand")}
                <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 transition-transform group-open:rotate-180" fill="currentColor"><path d="M6 9h12l-6 7z" /></svg>
              </summary>
              <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-border bg-background p-1 shadow-lg">
                {brands.map((b) => (
                  <li key={b.id}>
                    <Link href={{ pathname: "/parts", query: { cat: b.id } }} className={`block rounded-lg px-3 py-2 text-sm hover:bg-card ${b.id === brand?.id ? "font-semibold text-primary" : ""}`}>{b.name}</Link>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ) : null}
        {panel.length ? (
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-1.5 text-base text-ink/80">
              {t("cat.searchModels")}
              <span title={t("cat.searchHelp")} aria-label={t("cat.searchHelp")} role="img"
                className="grid h-4 w-4 place-items-center rounded-full bg-ink text-[0.65rem] font-bold leading-none text-background">i</span>
            </p>
            <ModelSearch groups={panel} open={series?.id ?? null} current={cat} placeholder={t("cat.searchModels")}
              empty={t("cat.noMatch")} expand={t("cat.expand")} collapse={t("cat.collapse")} />
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-col gap-5">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData({ "@type": "BreadcrumbList", itemListElement: crumbs }) }} />
        <h1 className="font-display text-2xl font-semibold sm:text-3xl">{accessories ? current.name : t("cat.title", { name: current.name })}</h1>

        <div className="flex flex-wrap items-center gap-2">
          {accessories ? null : <span className="text-sm font-semibold">{t("cat.device")}</span>}
          {path.map((c, i) => {
            const up = i === 0 ? null : path[i - 1];
            return (
              <span key={c.id} className="flex items-center gap-2">
                {i > 0 ? <span aria-hidden className="text-ink">→</span> : null}
                <span className="inline-flex min-h-9 items-center gap-2 rounded-full bg-card pl-3.5 pr-1.5 text-sm">
                  <Link href={{ pathname: "/parts", query: { cat: c.id } }} className="hover:text-primary">{c.name}</Link>
                  <Link href={up ? { pathname: "/parts", query: { cat: up.id } } : "/parts"} aria-label={t("cat.remove", { name: c.name })}
                    className="grid h-6 w-6 place-items-center rounded-full font-bold hover:bg-background">×</Link>
                </span>
              </span>
            );
          })}
          <Link href="/parts" className="ml-auto inline-flex min-h-9 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-primary">{t("cat.reset")} ×</Link>
        </div>

        {children.length ? (
          <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
            {children.map((c, i) => <li key={c.id}><PictureTile c={c} i={i} small href={{ pathname: "/parts", query: { cat: c.id } }} /></li>)}
          </ul>
        ) : null}

        {accessories ? null : <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">↓ {t("cat.typesHelp")}</p>
          <nav aria-label={t("cat.types")} className="flex flex-wrap gap-2">
            <Link href={{ pathname: "/parts", query: keep({ type: undefined, page: undefined }) }} aria-current={!type ? "true" : undefined}
              className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold transition-colors ${!type ? "bg-primary text-white" : "border border-border bg-background hover:border-primary"}`}>{t("cat.allTypes")}</Link>
            {TYPES.filter((k) => (typeCount.get(k) ?? 0) > 0 || k === type).map((k) => (
              <Link key={k} href={{ pathname: "/parts", query: keep({ type: k, page: undefined }) }} aria-current={type === k ? "true" : undefined}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors ${type === k ? "bg-primary text-white" : "border border-border bg-background hover:border-primary"}`}>
                {t(`type.${k}`)} <span className={type === k ? "text-white/85" : "text-muted"}>({typeCount.get(k) ?? 0})</span>
              </Link>
            ))}
          </nav>
        </div>}

        <InstantSearch id="parts-q-in" defaultValue={q} placeholder={t("cat.searchIn")} label={t("cat.searchIn")} button={t("search")}
          hidden={{ cat, ...(type ? { type } : {}) }} className="max-w-xl" />

        {items[0]?.trade ? <p className="alert-info">{t("tradeNote")}</p> : null}
        <p className="border-b border-border pb-3 text-sm text-muted" role="status">
          {total ? t("cat.showing", { from: (page - 1) * PER + 1, to: Math.min(page * PER, total), total, pages }) : t("count", { count: 0 })}
        </p>

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {items.map((p) => {
            const quality = accessories ? null : partQuality(p.name);
            return (
              <li key={p.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-background p-3 transition-colors hover:border-primary sm:p-4">
                <div className={`flex flex-1 flex-col gap-2 ${admin.byId.get(p.id)?.hidden ? "opacity-50" : ""}`}>
                <Link href={`/parts/item/${p.id}`} tabIndex={-1} aria-hidden className="block">
                  {p.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" loading="lazy" decoding="async" width={160} height={160} className="mx-auto aspect-square w-full max-w-40 rounded-lg bg-white object-contain" />
                ) : <div className="mx-auto aspect-square w-full max-w-40 rounded-lg bg-card" aria-hidden />}
                  </Link>
                {quality ? <span className={`w-fit rounded-full px-3 py-0.5 text-xs font-semibold ${quality.cls}`}>{quality.label}</span> : null}
                <p className="line-clamp-3 text-sm font-semibold leading-snug" title={p.name}><Link href={`/parts/item/${p.id}`} className="hover:text-primary hover:underline">{p.name}</Link></p>
                {p.sku ? <p className="text-xs text-muted">{t("sku")}: {p.sku}</p> : null}
                <p className="mt-auto text-base font-bold">{p.trade ? <>{formatKr(p.price_ex_vat_ore, locale)} <span className="text-xs font-normal text-muted">{t("exVat")}</span></> : formatKr(p.price_ore, locale)}</p>
                <p className={`${p.in_stock && !isAccessorySku(p.sku) ? "badge-success" : "badge-neutral"} w-fit`}>{stockLabel(p, t)}</p>
                </div>
                {p.in_stock && !admin.byId.get(p.id)?.hidden ? <AddToCart id={p.id} max={p.quantity || 20} labels={{ add: t("addToCart"), inCart: t.raw("inCart") as string, qty: t("qty"), less: t("less"), more: t("more") }} /> : null}
                {admin.byId.has(p.id) ? <PartAdmin o={admin.byId.get(p.id)!} locale={locale} vatBp={admin.vatBp} /> : null}
              </li>
            );
          })}
        </ul>

        {pages > 1 ? (
          <nav aria-label={t("cat.pages")} className="flex items-center gap-3">
            {page > 1 ? <Link href={{ pathname: "/parts", query: keep({ page: String(page - 1) }) }} className="btn-outline">{t("prev")}</Link> : null}
            <span className="text-sm text-muted">{t("cat.pageOf", { page, pages })}</span>
            {page < pages ? <Link href={{ pathname: "/parts", query: keep({ page: String(page + 1) }) }} className="btn-outline">{t("next")}</Link> : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
