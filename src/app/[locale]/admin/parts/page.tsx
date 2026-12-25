import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { toLocale } from "@/lib/auth/redirects";
import { AdminShell } from "@/lib/admin/page-shell";
import { createClient } from "@/lib/supabase/server";
import { formatKr } from "@/lib/partners/services";
import { AutoRefresh, PendingButton } from "@/components/site/PendingButton";
import { deletePartsKeys, savePartsCategories, savePartsKeys, savePartsSettings, syncPartsNow, resendPartsInvoiceAction, savePartsCarrier, savePartsDirectDefault, savePartsDirectLines, updatePartsOrder, updatePartsReturn } from "@/lib/parts/actions";
import { nextOrderSteps, orderDirect } from "@/lib/parts/steps";
import CopyButton from "@/components/admin/CopyButton";
import { isSyncRunning } from "@/lib/parts/server";
import type { PartOverride } from "@/lib/parts/price";
import { PartAdmin } from "../../parts/PartAdmin";
import WebshopToggle from "@/components/admin/WebshopToggle";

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
  shipping_carrier: string; free_shipping_from_eur: number | null; eu_shipping_ore: number | null; reverse_charge_enabled: boolean; return_days: number;
  ship_direct_default: boolean; eu_private_limit_eur: number | null;
};
type Order = { id: string; reference: string; status: string; delivery: string; total_ore: number; contact_name: string; contact_phone: string;
  ship_address: string | null; ship_postcode: string | null; ship_city: string | null; supplier_order_ref: string | null; created_at: string;
  ship_country: string; shipping_carrier: string | null; reverse_charge: boolean; buyer_vat_no: string | null; buyer_company: string | null;
  shipping_carrier_code: string | null; tracking: string | null; invoice_no: number | null;
  direct_carrier_code: string | null; direct_tracking: string | null;
  items: { line: number; name: string; sku: string | null; supplier_id: string; quantity: number; direct: boolean }[] };


async function Body({ locale, searchParams }: { locale: "da" | "en"; searchParams: SP }) {
  const t = await getTranslations({ locale, namespace: "AdminParts" });
  const tp = await getTranslations({ locale, namespace: "Parts" });
  const sp = await searchParams;
  const supabase = await createClient();
  const [st, keys, shops, cats, orders, count, carriers, euSales] = await Promise.all([
    supabase.from("parts_shop_settings").select("*").maybeSingle(),
    supabase.rpc("admin_parts_credentials_status"),
    supabase.from("partners").select("id, display_name").eq("status", "approved").order("display_name"),
    // Models (depth 3) are left out: ticking a series sells all its models.
    supabase.from("parts_categories").select("id, name, depth, selected").lte("depth", 2).order("position").limit(3000),
    supabase.from("parts_orders").select("id, reference, status, delivery, total_ore, contact_name, contact_phone, ship_address, ship_postcode, ship_city, supplier_order_ref, created_at, ship_country, shipping_carrier, reverse_charge, buyer_vat_no, buyer_company, shipping_carrier_code, tracking, invoice_no, direct_carrier_code, direct_tracking, items:parts_order_items(line, name, sku, supplier_id, quantity, direct)")
      .neq("status", "completed").neq("status", "cancelled").order("created_at", { ascending: false }).limit(50),
    supabase.from("parts_products").select("id", { count: "exact", head: true }).eq("active", true),
    supabase.from("parts_carriers").select("code, name, booking_url").order("position"),
    supabase.rpc("admin_parts_eu_private_sales"),
  ]);
  const s = st.data as Settings | null;
  const carrierList = (carriers.data ?? []) as { code: string; name: string; booking_url: string | null }[];
  const key = (keys.data as { key_hint: string | null; connected: boolean }[] | null)?.[0];
  // Webshop sales to private customers in other EU countries, in EUR ex VAT.
  const euUsed = (euSales.data as { this_year_ore: number; last_year_ore: number }[] | null)?.[0];
  const eur = (ore: number) => new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(ore / 100 / (s?.eur_dkk ?? 1));
  const syncing = isSyncRunning(s?.last_sync_note);
  const notice = ["saved", "keys", "cats", "sync", "connect", "order", "ret", "shop", "carrier"].map((k) => (typeof sp[k] === "string" ? `${k}.${sp[k]}` : null)).find(Boolean);
  const when = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" });
  const label = "flex flex-col gap-1 text-sm font-semibold";
  return (
    <>
      {notice ? <p role="status" className="alert-info">{t.has(`notice.${notice}`) ? t(`notice.${notice}` as "notice.saved.1") : notice}</p> : null}
      <WebshopToggle locale={locale} back="parts" />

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
          {/* Shipping prices now live per carrier (below); the old single values are kept as they are. */}
          <input type="hidden" name="shippingKr" value={s?.shipping_ore != null ? s.shipping_ore / 100 : ""} />
          <input type="hidden" name="carrier" value={s?.shipping_carrier ?? ""} />
          <input type="hidden" name="freeShippingEur" value={s?.free_shipping_from_eur ?? ""} />
          <input type="hidden" name="euShippingKr" value={s?.eu_shipping_ore != null ? s.eu_shipping_ore / 100 : ""} />
          {s?.shipping_enabled ? <input type="hidden" name="shipping" value="on" /> : null}
          <label className="flex items-center gap-2"><input type="checkbox" name="reverseCharge" defaultChecked={s?.reverse_charge_enabled} />{t("reverseCharge")}</label>
          <label className={label}>{t("euPrivateLimit")}<input name="euPrivateLimit" inputMode="decimal" defaultValue={s?.eu_private_limit_eur ?? ""} aria-describedby="eu-private-help" className="field" />
            <span id="eu-private-help" className="text-xs font-normal text-muted">{t("euPrivateHelp")}{" "}
              {euUsed && s?.eur_dkk ? t("euPrivateUsed", { now: eur(euUsed.this_year_ore), last: eur(euUsed.last_year_ore) }) : null}</span></label>
          <label className={label}>{t("returnDays")}<input name="returnDays" inputMode="numeric" defaultValue={s?.return_days ?? 14} className="field" /></label>
          <label className="flex items-center gap-2"><input type="checkbox" name="ending9" defaultChecked={s?.price_ending_9} />{t("ending9")}</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="pickup" defaultChecked={s?.pickup_enabled ?? true} />{t("pickup")}</label>
          <a href="#ms-carriers" className="link self-center text-sm">{t("carriersLink")}</a>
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

      <PartLists locale={locale} vatBp={s?.vat_bp ?? 0} />

      <ReturnsAdmin locale={locale} />

      <Carriers locale={locale} />

      <section aria-labelledby="ms-orders" className="flex flex-col gap-3">
        <h2 id="ms-orders" className="text-lg font-semibold">{t("ordersHeading")}</h2>
        <p className="text-sm text-muted">{t("ordersHelp")}</p>
        <form action={savePartsDirectDefault} className="surface flex flex-wrap items-center gap-3 p-3 text-sm">
          <input type="hidden" name="locale" value={locale} />
          <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="on" defaultChecked={s?.ship_direct_default ?? true} />{t("directDefault")}</label>
          <PendingButton className="btn-secondary" pendingLabel={t("working")}>{t("save")}</PendingButton>
          <span className="basis-full text-muted">{t("directDefaultHelp")}</span>
        </form>
        {((orders.data ?? []) as Order[]).length ? (
          <ul className="flex flex-col gap-3">
            {((orders.data ?? []) as Order[]).map((o) => {
              const delivery = o.delivery === "shipping" ? "shipping" : "pickup";
              const lines = [...o.items].sort((a, b) => a.line - b.line);
              const direct = orderDirect(delivery, lines.map((i) => i.direct));
              const next = nextOrderSteps(o.status, delivery, direct);
              const shipStep = delivery === "shipping" && (o.status === "packed" || o.status === "shipped" || (direct === "all" && o.status === "ordered"));
              const canTick = delivery === "shipping" && ["awaiting_payment", "paid", "ordered"].includes(o.status);
              const toSupplier = lines.filter((i) => i.direct);
              const address = [o.contact_name, o.buyer_company, o.ship_address, `${o.ship_postcode ?? ""} ${o.ship_city ?? ""}`.trim(), o.ship_country, o.contact_phone].filter((v): v is string => Boolean(v));
              const booking = carrierList.find((c) => c.code === o.shipping_carrier_code)?.booking_url;
              return (
                <li key={o.id} className="surface flex flex-col gap-2 p-4">
                  <p className="font-semibold">{o.reference} · {tp(`status.${o.status as "paid"}`)} · {formatKr(o.total_ore, locale)}</p>
                  <p className="text-sm">{o.buyer_company ? `${o.buyer_company} · ` : ""}{o.contact_name} · {o.contact_phone} · {o.delivery === "shipping" ? `${o.shipping_carrier ?? t("shipping")}: ${o.ship_address}, ${o.ship_postcode} ${o.ship_city}${o.ship_country !== "DK" ? `, ${o.ship_country}` : ""}` : t("pickup")}</p>
                  {o.reverse_charge ? <p className="text-sm font-semibold">{t("reverseChargeOrder", { vat: o.buyer_vat_no ?? "" })}</p> : null}
                  {canTick ? (
                    <form action={savePartsDirectLines} className="flex flex-col gap-1 text-sm">
                      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={o.id} />
                      <fieldset className="flex flex-col gap-1">
                        <legend className="sr-only">{t("directLegend")}</legend>
                        {lines.map((i) => (
                          <label key={i.line} className="flex flex-wrap items-center gap-2">
                            <input type="checkbox" name="direct" value={i.line} defaultChecked={i.direct} />
                            <span>{i.quantity} × {i.name} {i.sku ? `(SKU ${i.sku})` : ""}</span>
                            <span className="text-xs text-muted">{t("directTick")}</span>
                          </label>
                        ))}
                      </fieldset>
                      <div><PendingButton className="btn-outline" pendingLabel={t("working")}>{t("directSave")}</PendingButton></div>
                    </form>
                  ) : (
                    <ul className="text-sm">
                      {lines.map((i) => <li key={i.line}>{i.quantity} × {i.name} {i.sku ? `(SKU ${i.sku})` : ""}{delivery === "shipping" && i.direct ? <span className="text-muted"> · {t("directBadge")}</span> : null}</li>)}
                    </ul>
                  )}
                  {toSupplier.length && ["awaiting_payment", "paid", "ordered"].includes(o.status) ? (
                    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
                      <p className="font-semibold">{t("toSupplier", { mode: direct === "all" ? t("directAll") : t("directSome") })}</p>
                      <ul className="flex flex-col gap-1">
                        {toSupplier.map((i) => (
                          <li key={i.line} className="flex flex-wrap items-center gap-2">
                            <span>{i.quantity} × {i.sku ?? i.supplier_id}</span>
                            <CopyButton text={i.sku ?? i.supplier_id} label={t("copy")} done={t("copied")} />
                            <span className="text-muted">{i.name}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="font-semibold">{t("shipTo")}</p>
                      <ul className="flex flex-col gap-1">
                        {address.map((a, n) => (
                          <li key={n} className="flex flex-wrap items-center gap-2"><span>{a}</span><CopyButton text={a} label={t("copy")} done={t("copied")} /></li>
                        ))}
                      </ul>
                      <div><CopyButton text={address.join("\n")} label={t("copyAll")} done={t("copied")} /></div>
                    </div>
                  ) : null}
                  {direct === "some" && o.direct_tracking ? <p className="text-sm">{t("directTracking")}: {carrierList.find((c) => c.code === o.direct_carrier_code)?.name ?? ""} {o.direct_tracking}</p> : null}
                  {o.supplier_order_ref ? <p className="text-sm">{t("supplierRef")}: {o.supplier_order_ref}</p> : null}
                  {o.tracking ? <p className="text-sm">{t("tracking")}: {o.tracking}</p> : null}
                  {next.length || shipStep ? (
                    <form action={updatePartsOrder} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={o.id} />
                      {o.status === "paid" || o.status === "ordered" ? <label className={label}>{t("supplierRef")}<input name="supplierRef" maxLength={100} defaultValue={o.supplier_order_ref ?? ""} className="field" /></label> : null}
                      {shipStep ? (
                        <>
                          <label className={label}>{t("carrierLabel")}
                            <select name="carrier" defaultValue={o.shipping_carrier_code ?? ""} className="field" required={o.status === "packed"}>
                              <option value="">—</option>
                              {carrierList.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                            </select></label>
                          <label className={label}>{t("tracking")}<input name="tracking" maxLength={60} pattern="[A-Za-z0-9][A-Za-z0-9 \-]{2,59}" defaultValue={o.tracking ?? ""} className="field" /></label>
                          {direct === "some" ? (
                            <>
                              <label className={label}>{t("directCarrier")}
                                <select name="directCarrier" defaultValue={o.direct_carrier_code ?? ""} className="field" required={o.status === "packed" && !o.direct_carrier_code}>
                                  <option value="">—</option>
                                  {carrierList.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                                </select></label>
                              <label className={label}>{t("directTracking")}<input name="directTracking" maxLength={60} pattern="[A-Za-z0-9][A-Za-z0-9 \-]{2,59}" defaultValue={o.direct_tracking ?? ""} required={o.status === "packed" && !o.direct_tracking} className="field" /></label>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {next.map((n, i) => (
                        <PendingButton key={n} name="status" value={n} pendingLabel={t("working")} className={n === "cancelled" ? "btn-outline" : i === 0 ? "btn-primary" : "btn-secondary"}>{t(`to.${n as "ordered"}`)}</PendingButton>
                      ))}
                      {o.status === "shipped" ? <PendingButton name="status" value="shipped" pendingLabel={t("working")} className="btn-outline">{t("saveTracking")}</PendingButton> : null}
                    </form>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <a href={`/${locale}/admin/parts/slip?id=${o.id}`} target="_blank" rel="noopener" className="link">{t("packingSlip")}</a>
                    {shipStep && booking && direct !== "all" ? <a href={booking} target="_blank" rel="noopener noreferrer" className="link">{t("bookLabel")}</a> : null}
                    <a href={`/${locale}/parts/orders/${encodeURIComponent(o.reference)}`} className="link">{t("trackerLink")}</a>
                    {o.invoice_no ? (
                      <form action={resendPartsInvoiceAction}>
                        <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={o.id} />
                        <PendingButton className="link" pendingLabel={t("working")}>{t("resendInvoice", { no: o.invoice_no })}</PendingButton>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-muted">{t("noOrders")}</p>}
      </section>
    </>
  );
}

type Carrier = { code: string; name: string; price_dk_ore: number | null; price_eu_ore: number | null; free_from_eur: number | null; active: boolean;
  tracking_url: string | null; booking_url: string | null };

/** Shipping carriers: prices for Denmark and the EU, free-shipping limit, on/off. */
async function Carriers({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "AdminParts" });
  const supabase = await createClient();
  const { data } = await supabase.from("parts_carriers").select("code, name, price_dk_ore, price_eu_ore, free_from_eur, active, tracking_url, booking_url").order("position");
  const list = (data ?? []) as Carrier[];
  const label = "flex flex-col gap-1 text-sm font-semibold";
  const kr = (o: number | null) => (o === null ? "" : String(o / 100));
  const row = (c: Carrier | null) => (
    <form action={savePartsCarrier} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <input type="hidden" name="locale" value={locale} />
      {c ? <input type="hidden" name="code" value={c.code} /> : (
        <label className={label}>{t("carrierCode")}<input name="code" required pattern="[a-z0-9_\-]{2,20}" maxLength={20} className="field" /></label>
      )}
      <label className={label}>{t("carrierName")}<input name="name" required maxLength={40} defaultValue={c?.name ?? ""} className="field" /></label>
      <label className={label}>{t("carrierPriceDk")}<input name="priceDk" inputMode="decimal" defaultValue={kr(c?.price_dk_ore ?? null)} className="field" /></label>
      <label className={label}>{t("carrierPriceEu")}<input name="priceEu" inputMode="decimal" defaultValue={kr(c?.price_eu_ore ?? null)} className="field" /></label>
      <label className={label}>{t("carrierFree")}<input name="freeFromEur" inputMode="decimal" defaultValue={c?.free_from_eur ?? ""} className="field" /></label>
      <label className={`${label} col-span-2`}>{t("carrierTrackingUrl")}<input name="trackingUrl" type="url" maxLength={300} defaultValue={c?.tracking_url ?? ""} className="field" /></label>
      <label className={`${label} col-span-2`}>{t("carrierBookingUrl")}<input name="bookingUrl" type="url" maxLength={300} defaultValue={c?.booking_url ?? ""} className="field" /></label>
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="active" defaultChecked={c?.active ?? false} />{t("carrierActive")}</label>
      <div className="col-span-2 flex flex-wrap items-center gap-3 sm:col-span-3">
        <PendingButton className="btn-primary" pendingLabel={t("working")}>{c ? t("carrierSave") : t("carrierAdd")}</PendingButton>
        {c?.booking_url ? <a href={c.booking_url} target="_blank" rel="noopener noreferrer" className="link text-sm">{t("bookLabel")}</a> : null}
      </div>
    </form>
  );
  return (
    <section aria-labelledby="ms-carriers" className="surface flex flex-col gap-4 p-4">
      <h2 id="ms-carriers" className="text-lg font-semibold">{t("carriersHeading")}</h2>
      <p className="text-sm text-muted">{t("carriersHelp")}</p>
      {list.map((c) => (
        <div key={c.code} className="flex flex-col gap-2 border-t border-border pt-4">
          <p className="flex items-center gap-2 font-semibold">{c.name}
            <span className={c.active ? "badge-success" : "badge-neutral"}>{c.active ? t("carrierOn") : t("carrierOff")}</span></p>
          {row(c)}
        </div>
      ))}
      <details className="border-t border-border pt-4">
        <summary className="font-semibold">{t("carrierNew")}</summary>
        <div className="pt-3">{row(null)}</div>
      </details>
    </section>
  );
}

type AdminReturn = {
  id: string; reference: string; status: string; reason: string; comment: string | null; photo_paths: string[]; business: boolean; admin_note: string | null;
  refund_ore: number | null; refund_shipping: boolean; refund_error: string | null; credit_no: number | null; supplier_returned: boolean; created_at: string; order_id: string;
  order: { reference: string; contact_name: string; contact_phone: string; shipping_ore: number } | null;
  items: { line: number; quantity: number }[];
};

/** Returns waiting for the admin (and refunded ones not yet sent back to the supplier). */
async function ReturnsAdmin({ locale }: { locale: "da" | "en" }) {
  const t = await getTranslations({ locale, namespace: "PartsReturns" });
  const ta = await getTranslations({ locale, namespace: "AdminParts" });
  const supabase = await createClient();
  const { data } = await supabase.from("parts_returns")
    .select("id, reference, status, reason, comment, photo_paths, business, admin_note, refund_ore, refund_shipping, refund_error, credit_no, supplier_returned, created_at, order_id, order:parts_orders(reference, contact_name, contact_phone, shipping_ore), items:parts_return_items(line, quantity)")
    .or("status.in.(requested,approved,received),and(status.eq.refunded,supplier_returned.eq.false)")
    .order("created_at", { ascending: false }).limit(50);
  const rets = (data ?? []) as unknown as AdminReturn[];
  const orderIds = [...new Set(rets.map((r) => r.order_id))];
  const [lines, photos, suggested] = await Promise.all([
    orderIds.length ? supabase.from("parts_order_items").select("order_id, line, name, sku, supplier_id").in("order_id", orderIds) : Promise.resolve({ data: [] }),
    Promise.all(rets.map(async (r) => (r.photo_paths.length ? (await supabase.storage.from("parts-returns").createSignedUrls(r.photo_paths, 3600)).data ?? [] : []))),
    Promise.all(rets.map(async (r) => (r.status === "approved" ? ((await supabase.rpc("parts_return_suggested_ore", { p_return: r.id })).data as number | null) : null))),
  ]);
  const item = new Map(((lines.data ?? []) as { order_id: string; line: number; name: string; sku: string | null; supplier_id: string }[]).map((l) => [`${l.order_id}:${l.line}`, l]));
  const label = "flex flex-col gap-1 text-sm font-semibold";
  return (
    <section id="returns" aria-labelledby="ms-returns" className="flex flex-col gap-3">
      <h2 id="ms-returns" className="text-lg font-semibold">{t("adminHeading")}</h2>
      <p className="text-sm text-muted">{t("adminHelp")}</p>
      {rets.length ? (
        <ul className="flex flex-col gap-3">
          {rets.map((r, i) => (
            <li key={r.id} className="surface flex flex-col gap-2 p-4">
              <p className="font-semibold">{r.reference} · {t(`status.${r.status as "requested"}`)} · {ta("orderLabel")} {r.order?.reference}</p>
              <p className="text-sm">{r.order?.contact_name} · {r.order?.contact_phone} · {t(`reason.${r.reason as "wrong"}`)}{r.business ? ` · ${t("business")}` : ""}</p>
              <ul className="text-sm">
                {r.items.map((x) => {
                  const l = item.get(`${r.order_id}:${x.line}`);
                  return <li key={x.line}>{x.quantity} × {l?.name} {l?.sku ? `(SKU ${l.sku})` : ""}</li>;
                })}
              </ul>
              {r.comment ? <p className="text-sm">“{r.comment}”</p> : null}
              {photos[i].length ? (
                <div className="flex flex-wrap gap-2">
                  {photos[i].map((p, n) => p.signedUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <a key={n} href={p.signedUrl} target="_blank" rel="noreferrer"><img src={p.signedUrl} alt={t("photoAlt", { n: n + 1 })} className="h-20 w-20 rounded-lg object-cover" /></a>
                  ) : null)}
                </div>
              ) : null}
              {r.admin_note ? <p className="text-sm">{t("note")}: {r.admin_note}</p> : null}
              {r.refund_error ? <p role="alert" className="alert-warning text-sm">{t("refundError")}: {r.refund_error}</p> : null}
              {r.status === "requested" ? (
                <form action={updatePartsReturn} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="locale" value={locale} /><input type="hidden" name="returnId" value={r.id} />
                  <label className={label}>{t("note")}<input name="note" maxLength={1000} className="field" /></label>
                  <PendingButton name="action" value="approve" className="btn-primary" pendingLabel={ta("working")}>{t("approve")}</PendingButton>
                  <PendingButton name="action" value="reject" className="btn-outline" pendingLabel={ta("working")}>{t("reject")}</PendingButton>
                </form>
              ) : null}
              {r.status === "approved" ? (
                <form action={updatePartsReturn} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="locale" value={locale} /><input type="hidden" name="returnId" value={r.id} />
                  <label className={label}>{t("refundKr")}<input name="refundKr" inputMode="decimal" required defaultValue={suggested[i] != null ? (suggested[i] as number) / 100 : ""} className="field" /></label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="refundShipping" defaultChecked={r.reason !== "changed_mind" && (r.order?.shipping_ore ?? 0) > 0} />{t("refundShipping")}</label>
                  <label className={label}>{t("note")}<input name="note" maxLength={1000} className="field" /></label>
                  <PendingButton name="action" value="received" className="btn-primary" pendingLabel={ta("working")}>{t("markReceived")}</PendingButton>
                  <PendingButton name="action" value="close" className="btn-outline" pendingLabel={ta("working")}>{t("close")}</PendingButton>
                </form>
              ) : null}
              {r.status === "received" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <form action={updatePartsReturn}>
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="returnId" value={r.id} />
                    <PendingButton name="action" value="refund" className="btn-primary" pendingLabel={ta("working")}>{t("refundNow", { amount: formatKr(r.refund_ore ?? 0, locale) })}</PendingButton>
                  </form>
                  <form action={updatePartsReturn}>
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="returnId" value={r.id} />
                    <PendingButton name="action" value="close" className="btn-outline" pendingLabel={ta("working")}>{t("close")}</PendingButton>
                  </form>
                </div>
              ) : null}
              {r.status === "refunded" ? <p className="text-sm">{t("refunded", { amount: formatKr(r.refund_ore ?? 0, locale) })} · {t("creditNote")} {r.credit_no}</p> : null}
              {r.status !== "requested" ? (
                <form action={updatePartsReturn} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="locale" value={locale} /><input type="hidden" name="returnId" value={r.id} />
                  <span className="text-muted">{t("supplierNote")}</span>
                  <PendingButton name="action" value={r.supplier_returned ? "supplier_undo" : "supplier_done"} className="btn-outline" pendingLabel={ta("working")}>
                    {r.supplier_returned ? `✓ ${t("supplierDone")}` : t("supplierMark")}</PendingButton>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">{t("adminNone")}</p>}
    </section>
  );
}

/** Parts hidden from the webshop, with a manual price or with an own name, to find and undo them. */
async function PartLists({ locale, vatBp }: { locale: "da" | "en"; vatBp: number }) {
  const t = await getTranslations({ locale, namespace: "AdminParts.part" });
  const supabase = await createClient();
  const lists = await Promise.all((["hidden", "priced", "renamed"] as const).map(async (list) =>
    [list, ((await supabase.rpc("admin_part_overrides", { p_list: list })).data ?? []) as PartOverride[]] as const));
  return (
    <section aria-labelledby="ms-parts" className="surface flex flex-col gap-3 p-4">
      <h2 id="ms-parts" className="text-lg font-semibold">{t("listHeading")}</h2>
      <p className="text-sm text-muted">{t("listHelp")}</p>
      {lists.map(([list, rows]) => (
        <details key={list} className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer font-semibold">{t(list === "hidden" ? "listHidden" : list === "priced" ? "listPriced" : "listRenamed", { count: rows[0]?.total_count ?? 0 })}</summary>
          {rows.length ? (
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {rows.map((o) => (
                <li key={o.id} className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
                  <p className="font-semibold">{o.name}{o.sku ? <span className="font-normal text-muted"> · {o.sku}</span> : null}</p>
                  <PartAdmin o={o} locale={locale} vatBp={vatBp} />
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-muted">{t("listEmpty")}</p>}
        </details>
      ))}
    </section>
  );
}
