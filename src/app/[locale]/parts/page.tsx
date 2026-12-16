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
  const [cats, rows] = await Promise.all([
    supabase.from("parts_categories").select("id, name, parent_id, depth").order("position"),
    supabase.rpc("parts_catalog", { p_q: q || null, p_category: cat || null, p_limit: PER, p_offset: (page - 1) * PER }),
  ]);
  const categories = (cats.data ?? []) as { id: string; name: string; parent_id: string | null; depth: number }[];
  const ids = new Set(categories.map((c) => c.id));
  const top = categories.filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const items = (rows.data ?? []) as Row[];
  const total = items[0]?.total_count ?? 0;
  const chip = "inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold";
  return (
    <>
      {preview ? <p role="status" className="alert-warning">{t("preview")}</p> : null}
      <p className="text-muted">{t("intro")}</p>
      {items[0]?.trade ? <p className="alert-info">{t("tradeNote")}</p> : null}
      <form method="get" role="search" className="flex max-w-xl gap-2">
        {cat ? <input type="hidden" name="cat" value={cat} /> : null}
        <label className="sr-only" htmlFor="parts-q">{t("search")}</label>
        <input id="parts-q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} className="field flex-1" />
        <button type="submit" className="btn-primary">{t("search")}</button>
      </form>
      {top.length ? (
        <nav aria-label={t("categories")} className="flex flex-wrap gap-2">
          <Link href={{ pathname: "/parts", query: q ? { q } : {} }} className={`${chip} ${!cat ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{t("all")}</Link>
          {top.map((c) => (
            <Link key={c.id} href={{ pathname: "/parts", query: { cat: c.id, ...(q ? { q } : {}) } }}
              className={`${chip} ${cat === c.id ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{c.name}</Link>
          ))}
        </nav>
      ) : null}
      <p className="text-sm text-muted" role="status">{t("count", { count: total })}</p>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((p) => (
          <li key={p.id} className="surface flex flex-col gap-3 p-4">
            {p.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.image_url} alt="" loading="lazy" className="aspect-square w-full rounded-lg bg-white object-contain" />
            ) : <div className="surface-muted aspect-square w-full" aria-hidden />}
            <p className="font-semibold">{p.name}</p>
            {p.sku ? <p className="text-xs text-muted">{t("sku")}: {p.sku}</p> : null}
            <p className="mt-auto text-lg font-bold">{p.trade ? <>{formatKr(p.price_ex_vat_ore, locale)} <span className="text-sm font-normal text-muted">{t("exVat")}</span></> : formatKr(p.price_ore, locale)}</p>
            <p className={p.in_stock ? "badge-success w-fit" : "badge-neutral w-fit"}>{p.in_stock ? t("inStock") : t("outOfStock")}</p>
            {p.in_stock ? (
              <Link href={{ pathname: "/parts/order", query: { product: p.id } }} className="btn-primary">{t("buy")}</Link>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        {page > 1 ? <Link href={{ pathname: "/parts", query: { ...(q ? { q } : {}), ...(cat ? { cat } : {}), page: String(page - 1) } }} className="btn-outline">{t("prev")}</Link> : null}
        {page * PER < total ? <Link href={{ pathname: "/parts", query: { ...(q ? { q } : {}), ...(cat ? { cat } : {}), page: String(page + 1) } }} className="btn-outline">{t("next")}</Link> : null}
      </div>
    </>
  );
}
