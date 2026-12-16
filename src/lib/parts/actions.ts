"use server";

import { after } from "next/server";
import { cookies } from "next/headers";
import { CART_DONE_COOKIE, decodeCart, encodeCart } from "./cart";
import { revalidatePath, updateTag } from "next/cache";
import { SETTINGS_TAG } from "@/lib/site-settings";
import { redirect as nextRedirect } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { getUserAccess } from "@/lib/auth/access";
import { toLocale } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";
import { cleanKey } from "@/lib/payments/key-box";
import { keySecret } from "@/lib/payments/mobilepay";
import { sealSupplierKeys, supplierKeys } from "./supplier";
import { beginPartsPayment, markSyncStarted, refreshProducts, settlePartsPayment, syncCatalogue } from "./server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function isAdmin(): Promise<boolean> {
  const me = await getUserAccess();
  return !!me?.access.platformRoles.includes("admin");
}

function toAdmin(locale: "da" | "en", query: Record<string, string>) {
  revalidatePath(`/${locale}/admin/parts`);
  return redirect({ href: { pathname: "/admin/parts", query }, locale });
}

const num = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  return String(v ?? "").trim() === "" || !Number.isFinite(n) ? null : n;
};

/** Admin: shop on/off, seller, markup, rate, VAT, delivery. */
export async function savePartsSettings(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const seller = String(formData.get("seller") ?? "");
  const markup = num(formData.get("markup"));
  const trade = num(formData.get("tradeMarkup"));
  const vat = num(formData.get("vat"));
  const ship = num(formData.get("shippingKr"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_parts_settings", {
    p_enabled: formData.get("enabled") === "true",
    p_seller_partner_id: UUID.test(seller) ? seller : null,
    p_markup_bp: markup === null ? 0 : Math.round(markup * 100),
    p_trade_markup_bp: trade === null ? null : Math.round(trade * 100),
    p_eur_dkk: num(formData.get("rate")),
    p_vat_bp: vat === null ? 2500 : Math.round(vat * 100),
    p_price_ending_9: formData.get("ending9") === "on",
    p_pickup: formData.get("pickup") === "on",
    p_shipping: formData.get("shipping") === "on",
    p_shipping_ore: ship === null ? null : Math.round(ship * 100),
    p_supplier_base_url: String(formData.get("baseUrl") ?? "").trim().replace(/\/+$/, ""),
    p_consumer_name: String(formData.get("consumerName") ?? ""),
  });
  if (error) console.error("parts settings", error.code, error.message);
  updateTag(SETTINGS_TAG);
  return toAdmin(locale, { saved: error ? "0" : "1" });
}

/** Admin: MobileSentrix consumer key/secret (+ optional ms-token), sealed before they reach the database. */
export async function savePartsKeys(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const consumerKey = cleanKey(formData.get("consumerKey"));
  const consumerSecret = cleanKey(formData.get("consumerSecret"));
  const msRaw = String(formData.get("msToken") ?? "").trim();
  const msToken = msRaw ? cleanKey(msRaw) : "";
  if (!consumerKey || !consumerSecret || msToken === null) return toAdmin(locale, { keys: "invalid" });
  if (keySecret().length < 32) return toAdmin(locale, { keys: "no_secret" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_parts_credentials", {
    p_ciphertext: sealSupplierKeys({ consumerKey, consumerSecret, msToken: msToken || undefined }),
    p_key_hint: consumerKey.slice(-4), p_connected: false,
  });
  if (error) console.error("parts keys", error.code);
  return toAdmin(locale, { keys: error ? "failed" : "saved" });
}

export async function deletePartsKeys(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_parts_credentials");
  return toAdmin(locale, { keys: error ? "failed" : "deleted" });
}

/** Admin: which MobileSentrix categories are sold. */
export async function savePartsCategories(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const ids = formData.getAll("cat").map(String).filter((s) => /^[A-Za-z0-9_-]{1,40}$/.test(s));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_parts_categories", { p_ids: ids });
  return toAdmin(locale, { cats: error ? "0" : "1" });
}

/** Admin: fetch categories and products from MobileSentrix now. */
export async function syncPartsNow(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  // Walking the whole catalogue takes minutes (longer than a page request may
  // stay open through Cloudflare), so it runs after the reply; the page shows
  // the progress note.
  const started = await markSyncStarted();
  if (started) after(() => syncCatalogue().then(() => undefined));
  return toAdmin(locale, { sync: started ? "1" : "busy" });
}

/** Admin: move an order on. Ready/sent takes the money first; cancel gives it back first. */
export async function updatePartsOrder(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("orderId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!UUID.test(id) || !["ordered", "ready", "shipped", "completed", "cancelled"].includes(status)) return toAdmin(locale, {});
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  if (status === "ready" || status === "shipped" || status === "cancelled") {
    const ok = await settlePartsPayment(id, status === "cancelled" ? "release" : "capture");
    if (!ok) return toAdmin(locale, { order: "pay_failed" });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_parts_order", {
    p_order_id: id, p_status: status,
    p_supplier_ref: String(formData.get("supplierRef") ?? "").slice(0, 100),
    p_tracking: String(formData.get("tracking") ?? "").slice(0, 200),
    p_note: null,
  });
  if (error) console.error("parts order", error.code, error.message);
  return toAdmin(locale, { order: error ? "failed" : "saved" });
}

/**
 * Customer: buy one part. Stock and price are checked live at MobileSentrix
 * first; the database then prices the order from its fresh copy.
 */
export async function placePartsOrder(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  // Either one part (productId + qty) or the cart (items = "id:qty,id:qty").
  // Only ids and quantities come from the browser; parts_place_order prices them.
  const fromCart = formData.has("items");
  const productId = String(formData.get("productId") ?? "");
  const qty = Math.min(20, Math.max(1, Math.floor(Number(formData.get("qty")) || 1)));
  const items = fromCart ? decodeCart(formData.get("items")) : UUID.test(productId) ? [{ id: productId, qty }] : [];
  if (!items.length) return redirect({ href: "/parts", locale });
  const page: Record<string, string> = fromCart ? { cart: encodeCart(items) } : { product: productId, qty: String(qty) };
  const back = (error: string) => redirect({ href: { pathname: "/parts/order", query: { ...page, error } }, locale });
  if (!(await getUserAccess())) return redirect({ href: { pathname: "/login", query: { next: `/${locale}/parts/order?${new URLSearchParams(page)}` } }, locale });
  if (!(await supplierKeys()) || !(await refreshProducts(items.map((i) => i.id)))) return back("supplier");
  const supabase = await createClient();
  const field = (k: string, max: number) => String(formData.get(k) ?? "").trim().slice(0, max);
  // "Same as billing address": ship to the billing address.
  const same = formData.get("sameAddress") === "1";
  const { data, error } = await supabase.rpc("parts_place_order", {
    p_items: items,
    p_delivery: formData.get("delivery") === "shipping" ? "shipping" : "pickup",
    p_name: field("name", 120),
    p_phone: field("phone", 30),
    p_address: same ? field("billAddress", 200) : field("address", 200),
    p_postcode: same ? field("billPostcode", 4) : field("postcode", 4),
    p_city: same ? field("billCity", 100) : field("city", 100),
    p_email: field("email", 200) || null,
    p_bill_address: field("billAddress", 200) || null,
    p_bill_postcode: field("billPostcode", 4) || null,
    p_bill_city: field("billCity", 100) || null,
    p_company: field("company", 160) || null,
    p_cvr: field("cvr", 20).replace(/\D/g, "").slice(0, 8) || null,
  });
  if (error || typeof data !== "string") {
    console.error("parts place", error?.code, error?.message);
    return back(error?.code === "P0003" ? "stock" : error?.code === "23514" ? "details" : "failed");
  }
  // The order exists: let the browser empty its cart on the next parts page it shows.
  if (fromCart) (await cookies()).set(CART_DONE_COOKIE, "1", { path: "/", maxAge: 86400, sameSite: "lax", httpOnly: false });
  const r = await beginPartsPayment(data, locale, formData.get("method") === "card" ? "card" : "wallet");
  if ("url" in r) nextRedirect(r.url);
  return redirect({ href: { pathname: "/parts/order", query: { id: data, pay: r.reason } }, locale });
}

/** Customer: pay (again) for an unpaid order. */
export async function payPartsOrder(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("orderId") ?? "");
  if (!UUID.test(id)) return redirect({ href: "/parts", locale });
  const r = await beginPartsPayment(id, locale, formData.get("method") === "card" ? "card" : "wallet");
  if ("url" in r) nextRedirect(r.url);
  return redirect({ href: { pathname: "/parts/order", query: { id, pay: r.reason } }, locale });
}

export async function cancelPartsOrder(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("orderId") ?? "");
  if (!UUID.test(id)) return redirect({ href: "/parts", locale });
  const supabase = await createClient();
  await supabase.rpc("parts_cancel_unpaid_order", { p_order_id: id });
  revalidatePath(`/${locale}/parts/order`);
  return redirect({ href: { pathname: "/parts/order", query: { id } }, locale });
}
