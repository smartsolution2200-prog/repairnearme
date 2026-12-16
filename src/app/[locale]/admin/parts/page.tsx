import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { AutoRefresh, PendingButton } from "@/components/site/PendingButton";
import { deletePartsKeys, savePartsCategories, savePartsKeys, savePartsSettings, syncPartsNow, updatePartsOrder } from "@/lib/parts/actions";
import { isSyncRunning } from "@/lib/parts/server";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/parts">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "AdminParts" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/admin/parts">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <AdminShell locale={locale} ns="AdminParts">
      <Body locale={locale} searchParams={searchParams} />
    </AdminShell>
  );
}

type SP = Promise<Record<string, string | string[] | undefined>>;
type Settings = {
  enabled: boolean; seller_partner_id: string | null; markup_bp: number; trade_markup_bp: number | null; eur_dkk: number | null; vat_bp: number; price_ending_9: boolean;
  pickup_enabled: boolean; shipping_enabled: boolean; shipping_ore: number | null; supplier_base_url: string; consumer_name: string | null;
  last_sync_at: string | null; last_sync_note: string | null;
};
type Order = { id: string; reference: string; status: string; delivery: string; total_ore: number; contact_name: string; contact_phone: string;
  ship_address: string | null; ship_postcode: string | null; ship_city: string | null; supplier_order_ref: string | null; created_at: string;
  items: { name: string; sku: string | null; supplier_id: string; quantity: number }[] };

const NEXT: Record<string, string[]> = { paid: ["ordered", "cancelled"], ordered: ["ready", "shipped", "cancelled"], ready: ["completed", "cancelled"], shipped: ["completed", "cancelled"], awaiting_payment: ["cancelled"] };

async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const t = await getTranslations({ locale, namespace: "AdminParts" });
  const tp = await getTranslations({ locale, namespace: "Parts" });
  const sp = await searchParams;
  const supabase = await createClient();
  const [st, keys, shops, cats, orders, count] = await Promise.all([
    supabase.from("parts_shop_settings").select("*").maybeSingle(),
    supabase.rpc("admin_parts_credentials_status"),
    supabase.from("partners").select("id, display_name").eq("status", "approved").order("display_name"),
    // Models (depth 3) are left out: ticking a series sells all its models.
    supabase.from("parts_categories").select("id, name, depth, selected").lte("depth", 2).order("position").limit(3000),
    supabase.from("parts_orders").select("id, reference, status, delivery, total_ore, contact_name, contact_phone, ship_address, ship_postcode, ship_city, supplier_order_ref, created_at, items:parts_order_items(name, sku, supplier_id, quantity)")
      .neq("status", "completed").neq("status", "cancelled").order("created_at", { ascending: false }).limit(50),
    supabase.from("parts_products").select("id", { count: "exact", head: true }).eq("active", true),
  ]);
  const s = st.data as Settings | null;
  const key = (keys.data as { key_hint: string | null; connected: boolean }[] | null)?.[0];
  const { data: pub } = await supabase.rpc("parts_shop_public");
  const ready = !!(pub as { ready: boolean }[] | null)?.[0]?.ready;
  const syncing = isSyncRunning(s?.last_sync_note);
  const state = ready ? (s?.enabled ? "published" : "preview") : "notReady";
  const notice = ["saved", "keys", "cats", "sync", "connect", "order"].map((k) => (typeof sp[k] === "string" ? `${k}.${sp[k]}` : null)).find(Boolean);
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  const label = "flex flex-col gap-1 text-sm font-semibold";
  return (
    <>
      {notice ? <p role="status" className="alert-info">{t.has(`notice.${notice}`) ? t(`notice.${notice}` as "notice.saved.1") : notice}</p> : null}
      <p className={state === "published" ? "alert-success" : "alert-warning"}>{t(state)}</p>

      <section aria-labelledby="ms-keys" className="surface flex flex-col gap-3 p-4">
        <h2 id="ms-keys" className="text-lg font-semibold">{t("keysHeading")}</h2>
        <p className="text-sm">{t("keysHelp")}</p>
        <p className="text-sm font-semibold">{key ? (key.connected ? t("connected", { hint: key.key_hint ?? "" }) : t("keysSaved", { hint: key.key_hint ?? "" })) : t("noKeys")}</p>
        <form action={savePartsKeys} className="flex flex-col gap-3" autoComplete="off">
          <input type="hidden" name="locale" value={locale} />
          <label className={label}>Consumer key<input name="consumerKey" type="password" required autoComplete="off" spellCheck={false} className="field" /></label>
          <label className={label}>Consumer secret<input name="consumerSecret" type="password" required autoComplete="off" spellCheck={false} className="field" /></label>
          <label className={label}>{t("msToken")}<input name="msToken" type="password" autoComplete="off" spellCheck={false} className="field" /></label>
          <div><PendingButton className="btn-primary" pendingLabel={t("working")}>{t("saveKeys")}</PendingButton></div>
        </form>
        <div className="flex flex-wrap gap-3">
          {key ? <a href={`/api/mobilesentrix/connect?locale=${locale}`} className="btn-outline">{key.connected ? t("reconnect") : t("connect")}</a> : null}
          {key ? (
            <form action={deletePartsKeys}><input type="hidden" name="locale" value={locale} /><PendingButton className="link text-danger" pendingLabel={t("working")}>{t("deleteKeys")}</PendingButton></form>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="ms-settings" className="surface flex flex-col gap-3 p-4">
        <h2 id="ms-settings" className="text-lg font-semibold">{t("settingsHeading")}</h2>
        <form action={savePartsSettings} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input type="hidden" name="locale" value={locale} />
          <label className={label}>{t("status")}
            <select name="enabled" defaultValue={s?.enabled ? "true" : "false"} className="field"><option value="false">{t("off")}</option><option value="true">{t("on")}</option></select></label>
          <label className={label}>{t("seller")}
            <select name="seller" defaultValue={s?.seller_partner_id ?? ""} className="field">
              <option value="">—</option>
              {(shops.data ?? []).map((p) => <option key={p.id as string} value={p.id as string}>{p.display_name as string}</option>)}
            </select></label>
          <label className={label}>{t("markup")}<input name="markup" inputMode="decimal" defaultValue={s ? s.markup_bp / 100 : ""} className="field" /></label>
          <label className={label}>{t("tradeMarkup")}<input name="tradeMarkup" inputMode="decimal" defaultValue={s?.trade_markup_bp != null ? s.trade_markup_bp / 100 : ""} className="field" /></label>
          <label className={label}>{t("rate")}<input name="rate" inputMode="decimal" defaultValue={s?.eur_dkk ?? ""} className="field" /></label>
          <label className={label}>{t("vat")}<input name="vat" inputMode="decimal" defaultValue={s ? s.vat_bp / 100 : 25} className="field" /></label>
          <span className="hidden sm:block" />
          <label className={label}>{t("shippingKr")}<input name="shippingKr" inputMode="decimal" defaultValue={s?.shipping_ore != null ? s.shipping_ore / 100 : ""} className="field" /></label>
          <label className="flex items-center gap-2"><input type="checkbox" name="ending9" defaultChecked={s?.price_ending_9} />{t("ending9")}</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="pickup" defaultChecked={s?.pickup_enabled ?? true} />{t("pickup")}</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="shipping" defaultChecked={s?.shipping_enabled} />{t("shipping")}</label>
          <span />
          <label className={label}>{t("consumerName")}<input name="consumerName" defaultValue={s?.consumer_name ?? ""} className="field" /></label>
          <label className={label}>{t("baseUrl")}<input name="baseUrl" type="url" defaultValue={s?.supplier_base_url ?? ""} className="field" /></label>
          <p className="text-sm text-muted sm:col-span-2">{t("priceHelp")}</p>
          <div><PendingButton className="btn-primary" pendingLabel={t("working")}>{t("save")}</PendingButton></div>
        </form>
      </section>

      <section aria-labelledby="ms-cats" className="surface flex flex-col gap-3 p-4">
        <h2 id="ms-cats" className="text-lg font-semibold">{t("catsHeading")}</h2>
        {syncing ? <p role="status" className="alert-info flex items-center gap-2"><span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />{t("syncRunningHelp")}<AutoRefresh /></p> : null}
        <p className="text-sm">{t("syncInfo", { products: count.count ?? 0, when: s?.last_sync_at ? when.format(new Date(s.last_sync_at)) : "—", note: s?.last_sync_note ?? "" })}</p>
        <form action={syncPartsNow}><input type="hidden" name="locale" value={locale} /><PendingButton className="btn-primary" pendingLabel={t("working")} disabled={!key?.connected || syncing}>{syncing ? t("syncRunning") : t("syncNow")}</PendingButton></form>
        {(cats.data ?? []).length ? (
          <form action={savePartsCategories} className="flex flex-col gap-2">
            <input type="hidden" name="locale" value={locale} />
            <div className="max-h-96 overflow-y-auto rounded-lg border border-border p-3">
              {(cats.data ?? []).map((c) => (
                <label key={c.id as string} className="flex items-center gap-2 py-0.5" style={{ paddingLeft: `${Math.min(c.depth as number, 6) * 1.25}rem` }}>
                  <input type="checkbox" name="cat" value={c.id as string} defaultChecked={c.selected as boolean} />{c.name as string}
                </label>
              ))}
            </div>
            <div><PendingButton className="btn-primary" pendingLabel={t("working")}>{t("saveCats")}</PendingButton></div>
            <p className="text-sm text-muted">{t("catsHelp")}</p>
          </form>
        ) : <p className="text-sm text-muted">{t("noCats")}</p>}
      </section>

      <section aria-labelledby="ms-orders" className="flex flex-col gap-3">
        <h2 id="ms-orders" className="text-lg font-semibold">{t("ordersHeading")}</h2>
        <p className="text-sm text-muted">{t("ordersHelp")}</p>
        {((orders.data ?? []) as Order[]).length ? (
          <ul className="flex flex-col gap-3">
            {((orders.data ?? []) as Order[]).map((o) => (
              <li key={o.id} className="surface flex flex-col gap-2 p-4">
                <p className="font-semibold">{o.reference} · {tp(`status.${o.status as "paid"}`)} · {formatKr(o.total_ore, locale)}</p>
                <p className="text-sm">{o.contact_name} · {o.contact_phone} · {o.delivery === "shipping" ? `${o.ship_address}, ${o.ship_postcode} ${o.ship_city}` : t("pickup")}</p>
                <ul className="text-sm">
                  {o.items.map((i) => <li key={i.supplier_id}>{i.quantity} × {i.name} {i.sku ? `(SKU ${i.sku})` : ""}</li>)}
                </ul>
                {o.supplier_order_ref ? <p className="text-sm">{t("supplierRef")}: {o.supplier_order_ref}</p> : null}
                {(NEXT[o.status] ?? []).length ? (
                  <form action={updatePartsOrder} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={o.id} />
                    {o.status === "paid" ? <label className={label}>{t("supplierRef")}<input name="supplierRef" className="field" /></label> : null}
                    {o.status === "ordered" && o.delivery === "shipping" ? <label className={label}>{t("tracking")}<input name="tracking" className="field" /></label> : null}
                    {(NEXT[o.status] ?? []).map((n) => (
                      <PendingButton key={n} name="status" value={n} pendingLabel={t("working")} className={n === "cancelled" ? "btn-outline" : "btn-primary"}>{t(`to.${n as "ordered"}`)}</PendingButton>
                    ))}
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <p className="text-muted">{t("noOrders")}</p>}
      </section>
    </>
  );
}
