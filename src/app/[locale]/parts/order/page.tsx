import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { toLocale } from "@/lib/auth/redirects";
import { getUserAccess } from "@/lib/auth/access";
import { formatKr } from "@/lib/partners/services";
import { createClient } from "@/lib/supabase/server";
import { cancelPartsOrder, payPartsOrder, requestPartsReturn } from "@/lib/parts/actions";
import { SITE } from "@/lib/site";
import { PendingButton } from "@/components/site/PendingButton";
import { type CartLine, MAX_LINES, MAX_QTY, decodeCart, encodeCart } from "@/lib/parts/cart";
import { CartDone } from "../Cart";
import { EU_COUNTRIES } from "@/lib/parts/eu";
import { type CoAddress, type CoLabels, type CoLine, type CoPrefill, CheckoutForm } from "./CheckoutForm";

// ?cart=id:qty,...: checkout for the cart. ?product=<id>(&qty=n): checkout for one part.
// ?id=<order>: the order, its payment and invoice. None: my parts orders.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: PageProps<"/[locale]/parts/order">): Promise<Metadata> {
  const t = await getTranslations({ locale: toLocale((await params).locale), namespace: "Parts" });
  return { title: t("orderTitle"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/parts/order">) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6 sm:py-12">
      <Suspense fallback={null}><Body locale={locale} searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: SP }) {
  const sp = await searchParams;
  const product = typeof sp.product === "string" && UUID.test(sp.product) ? sp.product : "";
  const id = typeof sp.id === "string" && UUID.test(sp.id) ? sp.id : "";
  const isCart = !product && !id && typeof sp.cart === "string";
  const cart: CartLine[] = product ? [{ id: product, qty: Math.min(MAX_QTY, Math.max(1, Math.floor(Number(sp.qty)) || 1)) }] : isCart ? decodeCart(sp.cart) : [];
  const back = `/${locale}/parts/order${product ? `?product=${product}` : id ? `?id=${id}` : isCart ? `?cart=${encodeURIComponent(encodeCart(cart))}` : ""}`;
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: back } }, locale });
  if (product || isCart) return <Checkout locale={locale} cart={cart} single={Boolean(product)} sp={sp} />;
  const narrow = (node: React.ReactNode) => <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">{node}</div>;
  if (id) return narrow(<Order locale={locale} id={id} sp={sp} />);
  return narrow(<MyOrders locale={locale} />);
}

type Pub = { ready: boolean; pickup_enabled: boolean; shipping_enabled: boolean; shipping_ore: number | null; seller_name: string | null;
  shipping_carrier: string; free_shipping_from_ore: number | null; eu_enabled: boolean; eu_shipping_ore: number | null; eu_private_enabled?: boolean };
type CatRow = { id: string; name: string; sku: string | null; image_url: string | null; in_stock: boolean; quantity: number | null; price_ore: number; price_ex_vat_ore: number; trade: boolean };

const CO_KEYS = ["home", "cart", "checkout", "billing", "name", "company", "cvr", "cvrHelp", "street", "postcode", "city", "phone", "email",
  "sameAddress", "shipTo", "useSaved", "useNew", "pickSaved", "deliveryMethod", "pickup", "pickupInfo", "shipping", "shippingInfo",
  "free", "payMethod", "mobilepay", "mobilepayInfo", "card", "cardInfo", "yourCart", "each", "less", "more", "remove",
  "subtotalEx", "delivery", "vat", "total", "pay", "paying", "payNote", "empty", "continue", "tradeNote",
  "country", "vatNo", "vatHelp", "euNote", "reverseCharge", "shippingEu", "freeOver", "freeLeft", "freeReached",
  "buyerType", "buyerPrivate", "buyerCompany", "euPrivateNote"] as const;

/**
 * Checkout (cart or one part). Names, prices and stock are read again from the
 * database; the details are filled in from the account; business buyers
 * (partner shops, business accounts) also give company and CVR.
 */
async function Checkout({ locale, cart, single, sp }: { locale: Locale; cart: CartLine[]; single: boolean; sp: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const tc = await getTranslations({ locale, namespace: "Parts.co" });
  const supabase = await createClient();
  const me = await getUserAccess();
  const uid = me?.user.id ?? "";
  const [pub, carriers, prod, profile, addresses, biz, partner] = await Promise.all([
    supabase.rpc("parts_shop_public"),
    supabase.rpc("parts_shop_carriers"),
    cart.length ? supabase.rpc("parts_catalog", { p_ids: cart.map((l) => l.id), p_limit: MAX_LINES }) : Promise.resolve({ data: [] }),
    supabase.from("profiles").select("full_name, phone").eq("id", uid).maybeSingle(),
    supabase.from("addresses").select("id, label, street, postcode, city, is_default").eq("user_id", uid).order("is_default", { ascending: false }).limit(20),
    supabase.from("business_employees").select("business_accounts(name, cvr, street, postcode, city)").eq("user_id", uid).eq("active", true).limit(1).maybeSingle(),
    supabase.from("partner_employees").select("partners(legal_name, display_name, cvr, phone, status)").eq("user_id", uid).eq("active", true).limit(1).maybeSingle(),
  ]);
  const shop = (pub.data as Pub[] | null)?.[0];
  if (!shop?.ready) notFound();
  const found = new Map(((prod.data ?? []) as CatRow[]).map((p) => [p.id, p]));
  // Keep the cart's order; drop parts no longer for sale or out of stock; cap at the stock.
  const lines: CoLine[] = cart.flatMap((l) => {
    const p = found.get(l.id);
    if (!p?.in_stock) return [];
    const max = Math.min(MAX_QTY, p.quantity || MAX_QTY);
    return [{ id: p.id, name: p.name, sku: p.sku, image: p.image_url, qty: Math.min(l.qty, max), max, unitIncl: p.price_ore, unitEx: p.price_ex_vat_ore }];
  });
  if (single && !lines.length) notFound();
  const trade = Boolean(found.values().next().value?.trade);
  const one = <X,>(v: X | X[] | null | undefined): X | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const company = one((biz.data as { business_accounts: unknown } | null)?.business_accounts) as { name: string; cvr: string | null; street: string | null; postcode: string | null; city: string | null } | null;
  const shopCo = one((partner.data as { partners: unknown } | null)?.partners) as { legal_name: string | null; display_name: string | null; cvr: string | null; phone: string | null } | null;
  const saved = ((addresses.data ?? []) as { id: string; label: string | null; street: string; postcode: string; city: string }[])
    .filter((a) => /^[0-9]{4}$/.test(a.postcode ?? ""))
    .map((a): CoAddress => ({ id: a.id, label: a.label ?? "", street: a.street, postcode: a.postcode, city: a.city }));
  const home = saved[0];
  const prefill: CoPrefill = {
    name: (profile.data?.full_name as string | null) ?? "",
    email: me?.user.email ?? "",
    phone: (profile.data?.phone as string | null) ?? shopCo?.phone ?? "",
    company: company?.name ?? shopCo?.legal_name ?? shopCo?.display_name ?? "",
    cvr: company?.cvr ?? shopCo?.cvr ?? "",
    street: company?.street ?? home?.street ?? "",
    postcode: company?.postcode ?? home?.postcode ?? "",
    city: company?.city ?? home?.city ?? "",
  };
  const error = typeof sp.error === "string" && ["supplier", "stock", "details", "failed", "vat_invalid", "vat_unavailable", "eu_limit"].includes(sp.error) ? sp.error : null;
  // {amount} is filled in by the form (it changes with the cart).
  const labels = Object.fromEntries(CO_KEYS.map((k) => [k, k === "pickupInfo" ? tc(k, { shop: shop.seller_name ?? "" })
    : k === "freeOver" || k === "freeLeft" ? tc(k, { amount: "{amount}" }) : tc(k)])) as CoLabels;
  // Denmark first; other EU countries when the shop sells to companies (reverse charge) or private customers there.
  const abroad = shop.eu_enabled || (Boolean(shop.eu_private_enabled) && !trade);
  const names = new Intl.DisplayNames([locale === "da" ? "da" : "en"], { type: "region" });
  const countries = [{ code: "DK", name: names.of("DK") ?? "DK" },
    ...(abroad ? [...EU_COUNTRIES].map((c) => ({ code: c, name: names.of(c) ?? c })).sort((a, b) => a.name.localeCompare(b.name, locale)) : [])];
  return (
    <>
      <nav aria-label={tc("crumbs")} className="text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-2">
          <li><Link href="/" className="hover:text-primary">{tc("home")}</Link></li>
          <li aria-hidden>→</li>
          <li><Link href="/parts" className="hover:text-primary">{tc("cart")}</Link></li>
          <li aria-hidden>→</li>
          <li aria-current="page" className="font-semibold text-ink">{tc("checkout")}</li>
        </ol>
      </nav>
      <h1 className="page-title">{tc("checkout")}</h1>
      {error ? <p role="alert" className="alert-danger">{t(`error.${error as "failed"}`)}</p> : null}
      {lines.length < cart.length ? <p role="status" className="alert-warning">{t("cartGone")}</p> : null}
      <CheckoutForm locale={locale} lines={lines} single={single} trade={trade} saved={saved} prefill={prefill} labels={labels} countries={countries}
        shop={{ pickup: shop.pickup_enabled, shipping: shop.shipping_enabled, seller: shop.seller_name ?? "", eu: shop.eu_enabled, euPrivate: Boolean(shop.eu_private_enabled),
          carriers: ((carriers.data ?? []) as { code: string; name: string; price_dk_ore: number | null; price_eu_ore: number | null; free_from_ore: number | null }[])
            .map((c) => ({ code: c.code, name: c.name, dkOre: c.price_dk_ore, euOre: c.price_eu_ore, freeFromOre: c.free_from_ore })) }} />
    </>
  );
}

type OrderRow = { id: string; reference: string; status: string; delivery: string; subtotal_ore: number; shipping_ore: number; total_ore: number; tracking: string | null; created_at: string; invoice_no: number | null;
  shipping_carrier: string | null; reverse_charge: boolean; buyer_vat_no: string | null };

async function Order({ locale, id, sp }: { locale: Locale; id: string; sp: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const supabase = await createClient();
  const [o, items, pays] = await Promise.all([
    supabase.from("parts_orders").select("id, reference, status, delivery, subtotal_ore, shipping_ore, total_ore, tracking, created_at, invoice_no, shipping_carrier, reverse_charge, buyer_vat_no").eq("id", id).maybeSingle(),
    supabase.from("parts_order_items").select("line, name, sku, quantity, unit_price_ore").eq("order_id", id).order("line"),
    supabase.from("parts_order_payments").select("state").eq("order_id", id).order("created_at", { ascending: false }).limit(1),
  ]);
  const order = o.data as OrderRow | null;
  if (!order) notFound();
  const pay = typeof sp.pay === "string" ? sp.pay : "";
  const payState = (pays.data?.[0]?.state as string | undefined) ?? null;
  return (
    <>
      <CartDone />
      <p className="text-sm text-muted">{t("orderNumber")}</p>
      <h1 className="page-title">{order.reference}</h1>
      {pay && !pay.startsWith("state_") ? <p role="alert" className="alert-warning">{t("payProblem")}</p> : null}
      <p className="badge-info w-fit">{t(`status.${order.status as "paid"}`)}</p>
      {order.status !== "awaiting_payment" && order.status !== "cancelled" ? (
        <div role="status" className="flex flex-col gap-1 rounded-2xl border-2 border-[#15803d] bg-[#15803d]/10 p-5">
          <p className="text-lg font-semibold text-[#15803d]">✓ {t("received.title")}</p>
          <p>{t("received.text", { ref: order.reference })}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {order.status !== "awaiting_payment" ? <Link href={`/parts/orders/${encodeURIComponent(order.reference)}`} className="btn-primary">{t("track")}</Link> : null}
        {order.invoice_no ? (
          <>
            <a href={`/api/parts/invoice?ref=${encodeURIComponent(order.reference)}&lang=${locale}`} className="btn-outline" download>{t("downloadPdf")}</a>
            <Link href={{ pathname: "/parts/order/invoice", query: { id: order.id } }} className="btn-outline">{t("received.invoice", { no: order.invoice_no })}</Link>
          </>
        ) : null}
      </div>
      <ul className="surface flex flex-col gap-2 p-4">
        {(items.data ?? []).map((i) => (
          <li key={i.line as number} className="flex justify-between gap-3">
            <span>{i.quantity as number} × {i.name as string}</span>
            <span>{formatKr((i.unit_price_ore as number) * (i.quantity as number), locale)}</span>
          </li>
        ))}
        {order.delivery === "shipping" ? (
          <li className="flex justify-between"><span>{t("shippingLine")}{order.shipping_carrier ? ` (${order.shipping_carrier})` : ""}</span>
            <span>{order.shipping_ore ? formatKr(order.shipping_ore, locale) : t("freeShipping")}</span></li>
        ) : null}
        {order.reverse_charge ? <li className="text-sm text-muted">{t("reverseChargeLine", { vat: order.buyer_vat_no ?? "" })}</li> : null}
        <li className="flex justify-between border-t border-border pt-2 font-bold"><span>{t("total")}</span><span>{formatKr(order.total_ore, locale)}</span></li>
      </ul>
      {payState ? <p className="text-sm text-muted">{t("payment")}: {payState}</p> : null}
      {order.tracking ? <p>{t("tracking")}: {order.tracking}</p> : null}
      <p className="text-sm text-muted">{t(order.delivery === "shipping" ? "nextShipping" : "nextPickup")}</p>
      <Returns locale={locale} orderId={order.id} sp={sp} />
      {order.status === "awaiting_payment" ? (
        <div className="flex flex-col gap-3 sm:flex-row">
          <form action={payPartsOrder}>
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={order.id} />
            <button type="submit" name="method" value="wallet" className="btn-primary">{t("payMobilePay")}</button>
          </form>
          <form action={payPartsOrder}>
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={order.id} />
            <button type="submit" name="method" value="card" className="btn-outline">{t("payCard")}</button>
          </form>
          <form action={cancelPartsOrder}>
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={order.id} />
            <button type="submit" className="link">{t("cancel")}</button>
          </form>
        </div>
      ) : null}
      <Link href="/parts/order" className="link">{t("myOrders")}</Link>
    </>
  );
}

async function MyOrders({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const me = await getUserAccess();
  const supabase = await createClient();
  const { data } = await supabase.from("parts_orders").select("id, reference, status, total_ore, created_at, invoice_no")
    .eq("customer_id", me?.user.id ?? "").order("created_at", { ascending: false }).limit(50);
  return (
    <>
      <h1 className="page-title">{t("myOrders")}</h1>
      {(data ?? []).length ? (
        <ul className="flex flex-col gap-2">
          {(data as OrderRow[]).map((o) => (
            <li key={o.id} className="surface flex flex-wrap justify-between gap-2 p-4">
              <Link href={{ pathname: "/parts/order", query: { id: o.id } }} className="link font-semibold">{o.reference}</Link>
              <span className="flex flex-wrap items-center gap-3">
                {t(`status.${o.status as "paid"}`)} · {formatKr(o.total_ore, locale)}
                {o.status !== "awaiting_payment" && o.status !== "cancelled" ? <Link href={`/parts/orders/${encodeURIComponent(o.reference)}`} className="link">{t("trackShort")}</Link> : null}
                {o.invoice_no ? <a href={`/api/parts/invoice?ref=${encodeURIComponent(o.reference)}&lang=${locale}`} className="link" download>{t("downloadPdfShort")}</a> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">{t("noOrders")}</p>}
      <Link href="/parts" className="btn-primary w-fit">{t("title")}</Link>
    </>
  );
}

type Returnable = { line: number; name: string; sku: string | null; ordered: number; returnable: number; unit_price_ore: number; window_open: boolean; until: string | null };
type ReturnRow = { id: string; reference: string; status: string; reason: string; admin_note: string | null; refund_ore: number | null; refund_error: string | null; created_at: string;
  items: { line: number; quantity: number }[] };

/** The order's returns, and the "Request return" form while the return window is open. */
async function Returns({ locale, orderId, sp }: { locale: Locale; orderId: string; sp: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations({ locale, namespace: "PartsReturns" });
  const supabase = await createClient();
  const [rows, rets] = await Promise.all([
    supabase.rpc("parts_returnable", { p_order: orderId }),
    supabase.from("parts_returns").select("id, reference, status, reason, admin_note, refund_ore, refund_error, created_at, items:parts_return_items(line, quantity)")
      .eq("order_id", orderId).order("created_at"),
  ]);
  const lines = (rows.data ?? []) as Returnable[];
  const returns = (rets.data ?? []) as ReturnRow[];
  const open = lines.some((l) => l.window_open) && lines.some((l) => l.returnable > 0);
  const until = lines[0]?.until;
  const day = (iso: string) => new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "long", timeZone: "Europe/Copenhagen" }).format(new Date(iso));
  const name = new Map(lines.map((l) => [l.line, l.name]));
  const c = SITE.company;
  const err = typeof sp.rerr === "string" ? sp.rerr : "";
  if (!open && !returns.length) return null;
  return (
    <section aria-labelledby="returns" className="flex flex-col gap-3">
      <h2 id="returns" className="text-lg font-semibold">{t("heading")}</h2>
      {sp.returned === "1" ? <p role="status" className="alert-success">{t("sent")}{sp.photos === "failed" ? ` ${t("photosFailed")}` : ""}</p> : null}
      {returns.map((r) => (
        <div key={r.id} className="surface flex flex-col gap-2 p-4">
          <p className="font-semibold">{r.reference} · {t(`status.${r.status as "requested"}`)}</p>
          <p className="text-sm">{t(`reason.${r.reason as "wrong"}`)} · {r.items.map((i) => `${i.quantity} × ${name.get(i.line) ?? ""}`).join(", ")}</p>
          {r.status === "approved" ? (
            <p className="alert-info text-sm">{t("howTo", { ref: r.reference, address: `${c.name}, ${c.street}, ${c.postcode} ${c.city}` })}</p>
          ) : null}
          {r.admin_note && r.status !== "requested" ? <p className="text-sm">{t("note")}: {r.admin_note}</p> : null}
          {r.status === "refunded" && r.refund_ore !== null ? (
            <p className="text-sm">
              {t("refunded", { amount: formatKr(r.refund_ore, locale) })}{" "}
              <Link href={{ pathname: "/parts/order/invoice", query: { id: orderId, credit: r.id } }} className="link">{t("creditNote")}</Link>
            </p>
          ) : null}
        </div>
      ))}
      {open ? (
        sp.ret === "1" ? (
          <form action={requestPartsReturn} className="surface flex flex-col gap-4 p-4">
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="orderId" value={orderId} />
            <p className="text-sm text-muted">{until ? t("window", { date: day(until) }) : t("windowShipped")}</p>
            {err ? <p role="alert" className="alert-warning">{t.has(`error.${err}`) ? t(`error.${err as "failed"}`) : t("error.failed")}</p> : null}
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold">{t("items")}</legend>
              {lines.filter((l) => l.returnable > 0).map((l) => (
                <label key={l.line} className="flex items-center justify-between gap-3 text-sm">
                  <span>{l.name}{l.sku ? ` (${l.sku})` : ""} · {formatKr(l.unit_price_ore, locale)}</span>
                  <select name={`qty_${l.line}`} defaultValue={lines.filter((x) => x.returnable > 0).length === 1 ? String(l.returnable) : "0"} className="field w-20">
                    {Array.from({ length: l.returnable + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              ))}
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold">{t("reasonLabel")}</legend>
              {(["wrong", "faulty", "changed_mind"] as const).map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm"><input type="radio" name="reason" value={k} required />{t(`reason.${k}`)}</label>
              ))}
            </fieldset>
            <label className="flex flex-col gap-1 text-sm font-semibold">{t("comment")}
              <textarea name="comment" maxLength={1000} rows={3} className="field" /></label>
            <label className="flex flex-col gap-1 text-sm font-semibold">{t("photos")}
              <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple className="text-sm font-normal" />
              <span className="text-xs font-normal text-muted">{t("photosHelp")}</span></label>
            <p className="text-xs text-muted">{t("shippingRule")}</p>
            <div className="flex flex-wrap gap-3">
              <PendingButton className="btn-primary" pendingLabel={t("sending")}>{t("send")}</PendingButton>
              <Link href={{ pathname: "/parts/order", query: { id: orderId } }} className="btn-outline">{t("cancel")}</Link>
            </div>
          </form>
        ) : (
          <Link href={{ pathname: "/parts/order", query: { id: orderId, ret: "1" } }} className="btn-outline w-fit">{t("request")}</Link>
        )
      ) : null}
    </section>
  );
}
