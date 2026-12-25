import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { applyDefaultPrices, bulkUpdateDefaultPrices, copyShopPricesToDefault, saveDefaultPrice } from "@/lib/admin/default-prices-actions";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/prices">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminPrices" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/prices">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminPrices">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

type SP = Promise<Record<string, string | string[] | undefined>>;
type Opt = { slug?: string; id?: string; name_da: string; name_en: string };
type Row = {
  model_id: string; category_id: string; variant: string; price_ore: number; active: boolean;
  model_name: string; series: string | null; brand_name: string; device_type_name: string; category_name: string; total: number;
};

const PAGE = 100;
const INPUT = "min-h-11 max-w-full rounded-lg border border-border bg-background px-3";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary-hover";
const OUTLINE = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-semibold hover:bg-card";
const NOTICES = ["bulk", "saved", "applied", "copied"] as const;
const ERRORS = ["value", "confirm", "generic"] as const;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const t = await getTranslations({ locale, namespace: "AdminPrices" });
  const sp = await searchParams;
  const type = one(sp.type), brand = one(sp.brand), cat = one(sp.cat), q = one(sp.q).slice(0, 60);
  const page = Math.max(1, Math.min(1000, Number.parseInt(one(sp.page), 10) || 1));
  const supabase = await createClient();
  const [types, brands, cats, shops, list] = await Promise.all([
    supabase.from("device_types").select("slug, name_da, name_en").eq("active", true).order("sort_order"),
    supabase.from("brands").select("slug, name_da, name_en").eq("active", true).order("sort_order"),
    supabase.from("service_categories").select("id, name_da, name_en").eq("active", true).eq("device_repair", true).order("sort_order"),
    supabase.from("partners").select("id, display_name").order("display_name").order("id").range(0, 999),
    supabase.rpc("default_price_list", {
      p_device_type: type || null, p_brand: brand || null, p_category: cat || null, p_search: q || null,
      p_limit: PAGE, p_offset: (page - 1) * PAGE,
    }),
  ]);
  if (list.error) console.error("default price list failed", list.error.code);
  const rows = (list.data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const name = (o: Opt) => (locale === "da" ? o.name_da : o.name_en);
  const notice = NOTICES.find((n) => n === one(sp.done));
  const problem = ERRORS.find((e) => e === one(sp.error)) ?? (sp.error ? "generic" : null);
  const filters = { ...(type && { type }), ...(brand && { brand }), ...(cat && { cat }), ...(q && { q }) };
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      {Object.entries({ ...filters, page: String(page) }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </>
  );
  const select = (nameAttr: string, label: string, value: string, opts: Opt[], key: "slug" | "id") => (
    <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{label}
      <select name={nameAttr} defaultValue={value} className={INPUT}>
        <option value="">{t("all")}</option>
        {opts.map((o) => <option key={o[key]} value={o[key]}>{name(o)}</option>)}
      </select>
    </label>
  );

  return (
    <>
      {notice ? <p role="status" className="alert-success rounded-lg px-4 py-3">{t(`done.${notice}`, { n: Number(one(sp.n)) || 0 })}</p> : null}
      {problem ? <p role="alert" className="alert-danger rounded-lg px-4 py-3">{t(`error.${problem}`)}</p> : null}

      <section className="surface flex flex-col gap-3 rounded-2xl p-5" aria-labelledby="dp-filter">
        <h2 id="dp-filter" className="text-lg font-bold">{t("filterTitle")}</h2>
        <form method="get" className="flex flex-wrap items-end gap-3">
          {select("type", t("deviceType"), type, (types.data ?? []) as Opt[], "slug")}
          {select("brand", t("brand"), brand, (brands.data ?? []) as Opt[], "slug")}
          {select("cat", t("repair"), cat, (cats.data ?? []) as Opt[], "id")}
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{t("search")}
            <input name="q" defaultValue={q} maxLength={60} className={INPUT} /></label>
          <button className={OUTLINE}>{t("show")}</button>
        </form>
        <p className="text-sm text-muted">{t("count", { n: total })}</p>
      </section>

      <section className="surface flex flex-col gap-3 rounded-2xl p-5" aria-labelledby="dp-bulk">
        <h2 id="dp-bulk" className="text-lg font-bold">{t("bulkTitle")}</h2>
        <p className="text-sm text-muted">{t("bulkHelp", { n: total })}</p>
        <form action={bulkUpdateDefaultPrices} className="flex flex-wrap items-end gap-3">
          {hidden}
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{t("change")}
            <select name="mode" className={INPUT} defaultValue="percent">
              <option value="percent">{t("modes.percent")}</option>
              <option value="add">{t("modes.add")}</option>
              <option value="set">{t("modes.set")}</option>
            </select>
          </label>
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{t("value")}
            <input name="value" required inputMode="decimal" pattern="-?[0-9]+([.,][0-9]+)?" className={`${INPUT} w-32`} /></label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="end9" value="1" className="size-5" />{t("end9")}</label>
          <button className={BTN}>{t("bulkButton")}</button>
        </form>
      </section>

      <section className="surface flex flex-col gap-3 rounded-2xl p-5" aria-labelledby="dp-shops">
        <h2 id="dp-shops" className="text-lg font-bold">{t("shopsTitle")}</h2>
        <p className="text-sm text-muted">{t("shopsHelp")}</p>
        <form action={applyDefaultPrices} className="flex flex-wrap items-end gap-3">
          {hidden}
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{t("shop")}
            <select name="shop" className={INPUT} defaultValue="all">
              <option value="all">{t("allShops")}</option>
              {(shops.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{t("applyMode")}
            <select name="applyMode" className={INPUT} defaultValue="missing">
              <option value="missing">{t("applyMissing")}</option>
              <option value="replace">{t("applyReplace")}</option>
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="1" className="size-5" />{t("confirmReplace")}</label>
          <button className={BTN}>{t("applyButton")}</button>
        </form>
        <form action={copyShopPricesToDefault} className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
          {hidden}
          <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm font-semibold">{t("copyFrom")}
            <select name="shop" className={INPUT} required>
              {(shops.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
            </select>
          </label>
          <button className={OUTLINE}>{t("copyButton")}</button>
        </form>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="dp-list">
        <h2 id="dp-list" className="text-lg font-bold">{t("listTitle")}</h2>
        {rows.length === 0 ? <p className="text-muted">{t("empty")}</p> : (
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
            {rows.map((r) => (
              <li key={`${r.model_id}/${r.category_id}/${r.variant}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.model_name} <span className="font-normal text-muted">· {r.brand_name} · {r.device_type_name}</span></p>
                  <p className="text-sm">{r.category_name}{r.variant ? ` · ${r.variant}` : ""} — {formatKr(r.price_ore, locale)}{r.active ? "" : ` (${t("off")})`}</p>
                </div>
                <form action={saveDefaultPrice} className="flex flex-wrap items-end gap-2">
                  {hidden}
                  <input type="hidden" name="model" value={r.model_id} />
                  <input type="hidden" name="category" value={r.category_id} />
                  <input type="hidden" name="variant" value={r.variant} />
                  <label className="flex flex-col gap-1 text-xs font-semibold">{t("priceKr")}
                    <input name="price" required inputMode="decimal" defaultValue={String(r.price_ore / 100)} className={`${INPUT} w-28`} /></label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">{t("status")}
                    <select name="active" defaultValue={r.active ? "1" : "0"} className={INPUT}>
                      <option value="1">{t("on")}</option>
                      <option value="0">{t("off")}</option>
                    </select>
                  </label>
                  <button className={OUTLINE}>{t("save")}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 ? (
          <nav aria-label={t("pages")} className="flex items-center justify-between gap-3">
            {page > 1 ? <Link className="link" href={{ pathname: "/admin/prices", query: { ...filters, page: String(page - 1) } }}>{t("prev")}</Link> : <span />}
            <span className="text-sm text-muted">{t("pageOf", { page, pages })}</span>
            {page < pages ? <Link className="link" href={{ pathname: "/admin/prices", query: { ...filters, page: String(page + 1) } }}>{t("next")}</Link> : <span />}
          </nav>
        ) : null}
      </section>
    </>
  );
}
