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
import { cancelPartsOrder, payPartsOrder, placePartsOrder } from "@/lib/parts/actions";
import { type CartLine, MAX_LINES, MAX_QTY, decodeCart, encodeCart } from "@/lib/parts/cart";
import { CartDone, CartLineEdit } from "../Cart";
import { stockLabel } from "../ui";

// ?product=<id>: checkout for one part. ?cart=id:qty,...: the cart. ?id=<order>: the order and its payment. None: my parts orders.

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
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <Suspense fallback={null}><Body locale={locale} searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Body({ locale, searchParams }: { locale: Locale; searchParams: SP }) {
  const sp = await searchParams;
  const product = typeof sp.product === "string" && UUID.test(sp.product) ? sp.product : "";
  const id = typeof sp.id === "string" && UUID.test(sp.id) ? sp.id : "";
  const isCart = !product && !id && typeof sp.cart === "string";
  const cart = isCart ? decodeCart(sp.cart) : [];
  const back = `/${locale}/parts/order${product ? `?product=${product}` : id ? `?id=${id}` : isCart ? `?cart=${encodeURIComponent(encodeCart(cart))}` : ""}`;
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: back } }, locale });
  if (product) return <Checkout locale={locale} productId={product} sp={sp} />;
  if (id) return <Order locale={locale} id={id} sp={sp} />;
  if (isCart) return <CartCheckout locale={locale} cart={cart} sp={sp} />;
  return <MyOrders locale={locale} />;
}

type Pub = { ready: boolean; pickup_enabled: boolean; shipping_enabled: boolean; shipping_ore: number | null; seller_name: string | null };

async function Checkout({ locale, productId, sp }: { locale: Locale; productId: string; sp: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const supabase = await createClient();
  const [pub, prod] = await Promise.all([
    supabase.rpc("parts_shop_public"),
    supabase.rpc("parts_catalog", { p_ids: [productId], p_limit: 1 }),
  ]);
  const shop = (pub.data as Pub[] | null)?.[0];
  const p = (prod.data as { id: string; name: string; sku: string | null; image_url: string | null; in_stock: boolean; quantity: number | null; price_ore: number; price_ex_vat_ore: number; trade: boolean }[] | null)?.[0];
  if (!shop?.ready || !p) notFound();
  const error = typeof sp.error === "string" && ["supplier", "stock", "details", "failed"].includes(sp.error) ? sp.error : null;
  const qty = Math.min(20, Math.max(1, Number(sp.qty) || 1));
  return (
    <>
      <h1 className="page-title">{t("checkout")}</h1>
      {error ? <p role="alert" className="alert-danger">{t(`error.${error as "failed"}`)}</p> : null}
      <div className="surface flex gap-4 p-4">
        {p.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image_url} alt="" className="h-24 w-24 rounded-lg bg-white object-contain" />
        ) : null}
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{p.name}</p>
          {p.sku ? <p className="text-xs text-muted">{t("sku")}: {p.sku}</p> : null}
          <p className="text-lg font-bold">{formatKr(p.trade ? p.price_ex_vat_ore : p.price_ore, locale)} <span className="text-sm font-normal text-muted">{p.trade ? t("exVat") : ""} {t("each")}</span></p>
          {p.trade ? <p className="text-sm text-muted">{t("inclVat", { price: formatKr(p.price_ore, locale) })}</p> : null}
          <p className={`${p.in_stock ? "badge-success" : "badge-neutral"} w-fit`}>{stockLabel(p, t)}</p>
        </div>
      </div>
      <form action={placePartsOrder} className="flex flex-col gap-4">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="productId" value={p.id} />
        <label className="flex flex-col gap-1 font-semibold">{t("qty")}
          <input name="qty" type="number" min={1} max={Math.min(20, p.quantity || 20)} defaultValue={Math.min(qty, p.quantity || 20)} required className="field w-28" /></label>
        <CheckoutFields locale={locale} shop={shop} t={t} />
      </form>
    </>
  );
}

type OrderRow = { id: string; reference: string; status: string; delivery: string; subtotal_ore: number; shipping_ore: number; total_ore: number; tracking: string | null; created_at: string };

async function Order({ locale, id, sp }: { locale: Locale; id: string; sp: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const supabase = await createClient();
  const [o, items, pays] = await Promise.all([
    supabase.from("parts_orders").select("id, reference, status, delivery, subtotal_ore, shipping_ore, total_ore, tracking, created_at").eq("id", id).maybeSingle(),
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
      <ul className="surface flex flex-col gap-2 p-4">
        {(items.data ?? []).map((i) => (
          <li key={i.line as number} className="flex justify-between gap-3">
            <span>{i.quantity as number} × {i.name as string}</span>
            <span>{formatKr((i.unit_price_ore as number) * (i.quantity as number), locale)}</span>
          </li>
        ))}
        {order.shipping_ore ? <li className="flex justify-between"><span>{t("shippingLine")}</span><span>{formatKr(order.shipping_ore, locale)}</span></li> : null}
        <li className="flex justify-between border-t border-border pt-2 font-bold"><span>{t("total")}</span><span>{formatKr(order.total_ore, locale)}</span></li>
      </ul>
      {payState ? <p className="text-sm text-muted">{t("payment")}: {payState}</p> : null}
      {order.tracking ? <p>{t("tracking")}: {order.tracking}</p> : null}
      <p className="text-sm text-muted">{t(order.delivery === "shipping" ? "nextShipping" : "nextPickup")}</p>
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
  const { data } = await supabase.from("parts_orders").select("id, reference, status, total_ore, created_at")
    .eq("customer_id", me?.user.id ?? "").order("created_at", { ascending: false }).limit(50);
  return (
    <>
      <h1 className="page-title">{t("myOrders")}</h1>
      {(data ?? []).length ? (
        <ul className="flex flex-col gap-2">
          {(data as OrderRow[]).map((o) => (
            <li key={o.id} className="surface flex flex-wrap justify-between gap-2 p-4">
              <Link href={{ pathname: "/parts/order", query: { id: o.id } }} className="link font-semibold">{o.reference}</Link>
              <span>{t(`status.${o.status as "paid"}`)} · {formatKr(o.total_ore, locale)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">{t("noOrders")}</p>}
      <Link href="/parts" className="btn-primary w-fit">{t("title")}</Link>
    </>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"Parts">>>;

/** Delivery, contact details and the pay buttons: shared by the one-part checkout and the cart. */
function CheckoutFields({ locale, shop, t }: { locale: Locale; shop: Pub; t: T }) {
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="font-semibold">{t("delivery")}</legend>
        {shop.pickup_enabled ? (
          <label className="flex items-center gap-2"><input type="radio" name="delivery" value="pickup" defaultChecked />{t("pickup", { shop: shop.seller_name ?? "" })}</label>
        ) : null}
        {shop.shipping_enabled ? (
          <label className="flex items-center gap-2"><input type="radio" name="delivery" value="shipping" defaultChecked={!shop.pickup_enabled} />{t("shipping", { price: formatKr(shop.shipping_ore ?? 0, locale) })}</label>
        ) : null}
      </fieldset>
      <label className="flex flex-col gap-1 font-semibold">{t("name")}<input name="name" required maxLength={120} autoComplete="name" className="field" /></label>
      <label className="flex flex-col gap-1 font-semibold">{t("phone")}<input name="phone" required minLength={6} maxLength={30} autoComplete="tel" inputMode="tel" className="field" /></label>
      {shop.shipping_enabled ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-muted">{t("addressHelp")}</legend>
          <label className="flex flex-col gap-1 font-semibold">{t("address")}<input name="address" maxLength={200} autoComplete="street-address" className="field" /></label>
          <div className="flex gap-3">
            <label className="flex flex-col gap-1 font-semibold">{t("postcode")}<input name="postcode" pattern="[0-9]{4}" autoComplete="postal-code" className="field w-28" /></label>
            <label className="flex flex-1 flex-col gap-1 font-semibold">{t("city")}<input name="city" maxLength={100} autoComplete="address-level2" className="field" /></label>
          </div>
        </fieldset>
      ) : null}
      <p className="text-sm text-muted">{t("payNote")}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <button type="submit" name="method" value="wallet" className="btn-primary">{t("payMobilePay")}</button>
        <button type="submit" name="method" value="card" className="btn-outline">{t("payCard")}</button>
      </div>
    </>
  );
}

type CartRow = { id: string; name: string; sku: string | null; image_url: string | null; in_stock: boolean; quantity: number | null; price_ore: number; price_ex_vat_ore: number; trade: boolean };

/** ?cart=id:qty,...: the cart from the browser. Names, prices and stock are read again here. */
async function CartCheckout({ locale, cart, sp }: { locale: Locale; cart: CartLine[]; sp: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations({ locale, namespace: "Parts" });
  const supabase = await createClient();
  const [pub, prod] = await Promise.all([
    supabase.rpc("parts_shop_public"),
    cart.length ? supabase.rpc("parts_catalog", { p_ids: cart.map((l) => l.id), p_limit: MAX_LINES }) : Promise.resolve({ data: [] }),
  ]);
  const shop = (pub.data as Pub[] | null)?.[0];
  if (!shop?.ready) notFound();
  const found = new Map(((prod.data ?? []) as CartRow[]).map((p) => [p.id, p]));
  // Keep the cart's order; drop parts no longer for sale or out of stock; cap at the stock.
  const lines = cart.flatMap((l) => {
    const p = found.get(l.id);
    if (!p?.in_stock) return [];
    const max = Math.min(MAX_QTY, p.quantity || MAX_QTY);
    return [{ p, qty: Math.min(l.qty, max), max }];
  });
  const kept = lines.map((l) => ({ id: l.p.id, qty: l.qty }));
  const gone = lines.length < cart.length;
  const trade = lines[0]?.p.trade ?? false;
  const total = lines.reduce((n, l) => n + (trade ? l.p.price_ex_vat_ore : l.p.price_ore) * l.qty, 0);
  const error = typeof sp.error === "string" && ["supplier", "stock", "details", "failed"].includes(sp.error) ? sp.error : null;
  return (
    <>
      <h1 className="page-title">{t("cartTitle")}</h1>
      {error ? <p role="alert" className="alert-danger">{t(`error.${error as "failed"}`)}</p> : null}
      {gone ? <p role="status" className="alert-warning">{t("cartGone")}</p> : null}
      {lines.length ? (
        <>
          <ul className="surface flex flex-col divide-y divide-border">
            {lines.map(({ p, qty, max }) => (
              <li key={p.id} className="flex flex-wrap items-center gap-4 p-4">
                {p.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" className="h-16 w-16 rounded-lg bg-white object-contain" />
                ) : <div aria-hidden className="h-16 w-16 rounded-lg bg-card" />}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="line-clamp-2 font-semibold">{p.name}</p>
                  {p.sku ? <p className="text-xs text-muted">{t("sku")}: {p.sku}</p> : null}
                  <p className="text-sm text-muted">{formatKr(trade ? p.price_ex_vat_ore : p.price_ore, locale)} {t("each")}</p>
                </div>
                <CartLineEdit id={p.id} qty={qty} max={max} lines={kept} labels={{ qty: t("qty"), remove: t("remove") }} />
                <p className="w-24 text-right font-bold">{formatKr((trade ? p.price_ex_vat_ore : p.price_ore) * qty, locale)}</p>
              </li>
            ))}
          </ul>
          <p className="flex justify-between text-lg font-bold">
            <span>{t("cartTotal")} {trade ? <span className="text-sm font-normal text-muted">{t("exVat")}</span> : null}</span>
            <span>{formatKr(total, locale)}</span>
          </p>
          <form action={placePartsOrder} className="flex flex-col gap-4">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="items" value={encodeCart(kept)} />
            <CheckoutFields locale={locale} shop={shop} t={t} />
          </form>
        </>
      ) : <p className="surface p-6 text-muted">{t("cartEmpty")}</p>}
      <Link href="/parts" className="btn-outline w-fit">{t("cartShop")}</Link>
    </>
  );
}
