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
import { createServiceClient } from "@/lib/supabase/service";
import { isEuCountry } from "./eu";
import { checkVatNumber } from "./vies";
import { cleanKey } from "@/lib/payments/key-box";
import { keySecret } from "@/lib/payments/mobilepay";
import { sealSupplierKeys, supplierKeys } from "./supplier";
import { beginPartsPayment, markSyncStarted, refreshProducts, refundPartsReturn, settlePartsPayment, syncCatalogue } from "./server";
import { resendPartsInvoice, sendPartsMails, sendPartsStepMails, sendReturnMails } from "./mail";
import { TRACKING_RE, capturesAt, orderDirect } from "./steps";
import { TASK_PHOTO_MAX, TASK_PHOTO_TYPES, looksLikeImage } from "@/lib/tasks/tasks";

/** Pictures per spare parts return: set_parts_return_photos has the same limit. */
const RETURN_PHOTOS = 3;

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
  const euShip = num(formData.get("euShippingKr"));
  const freeEur = num(formData.get("freeShippingEur"));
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
    p_shipping_carrier: String(formData.get("carrier") ?? "").trim().slice(0, 40) || null,
    p_free_shipping_eur: freeEur !== null && freeEur > 0 ? freeEur : null,
    p_eu_shipping_ore: euShip === null ? null : Math.round(euShip * 100),
    p_reverse_charge: formData.get("reverseCharge") === "on",
  });
  const days = num(formData.get("returnDays"));
  const rd = error ? null : await supabase.rpc("admin_save_parts_return_days", { p_days: days === null ? 14 : Math.round(days) });
  if (rd?.error) console.error("parts return days", rd.error.code);
  const euLimit = num(formData.get("euPrivateLimit"));
  const el = error ? null : await supabase.rpc("admin_save_parts_eu_private_limit", { p_eur: euLimit !== null && euLimit > 0 ? euLimit : null });
  if (el?.error) console.error("parts eu private limit", el.error.code);
  if (error) console.error("parts settings", error.code, error.message);
  updateTag(SETTINGS_TAG);
  return toAdmin(locale, { saved: error || rd?.error || el?.error ? "0" : "1" });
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
  const STATUSES = ["paid", "ordered", "supplier_received", "packed", "ready", "shipped", "completed", "cancelled"];
  if (!UUID.test(id) || !STATUSES.includes(status)) return toAdmin(locale, {});
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const supabase = await createClient();
  const { data: cur } = await supabase.from("parts_orders").select("status, delivery, direct_carrier_code, direct_tracking, items:parts_order_items(direct)").eq("id", id).maybeSingle();
  if (!cur) return toAdmin(locale, { order: "failed" });
  const delivery = cur.delivery === "shipping" ? "shipping" : "pickup";
  const direct = orderDirect(delivery, ((cur.items ?? []) as { direct: boolean }[]).map((i) => i.direct));
  const tracking = String(formData.get("tracking") ?? "").trim().slice(0, 60);
  if (tracking && !TRACKING_RE.test(tracking)) return toAdmin(locale, { order: "tracking" });
  const carrier = String(formData.get("carrier") ?? "").trim().slice(0, 20);
  if (status === "shipped" && cur.status !== "shipped" && !carrier) return toAdmin(locale, { order: "carrier" });
  // Some lines go straight from the supplier: their carrier and tracking number
  // are saved first, and both shipments must be known before Sendt.
  const directCarrier = String(formData.get("directCarrier") ?? "").trim().slice(0, 20);
  const directTracking = String(formData.get("directTracking") ?? "").trim().slice(0, 60);
  if (directTracking && !TRACKING_RE.test(directTracking)) return toAdmin(locale, { order: "tracking" });
  if (direct === "some" && (directCarrier || directTracking)) {
    const { error: dErr } = await supabase.rpc("admin_set_parts_direct_shipment", { p_order_id: id, p_carrier: directCarrier || null, p_tracking: directTracking || null });
    if (dErr) return toAdmin(locale, { order: dErr.hint === "tracking" || dErr.hint === "carrier" ? dErr.hint : "failed" });
  }
  if (status === "shipped" && cur.status !== "shipped" && direct === "some"
      && !((directCarrier || cur.direct_carrier_code) && (directTracking || cur.direct_tracking))) {
    return toAdmin(locale, { order: "direct_tracking" });
  }
  // The money is taken when the parts leave (sent, or picked up) and given back on cancel.
  if (status !== cur.status && (capturesAt(status, delivery) || status === "cancelled")) {
    const ok = await settlePartsPayment(id, status === "cancelled" ? "release" : "capture");
    if (!ok) return toAdmin(locale, { order: "pay_failed" });
  }
  const { error } = await supabase.rpc("admin_update_parts_order", {
    p_order_id: id, p_status: status,
    p_supplier_ref: String(formData.get("supplierRef") ?? "").slice(0, 100),
    p_tracking: tracking,
    p_note: null,
    p_carrier: carrier || null,
  });
  if (error) console.error("parts order", error.code, error.message);
  else after(async () => {
    await sendPartsMails(id);
    await sendPartsStepMails(id);
  });
  return toAdmin(locale, { order: error ? (error.hint === "carrier" || error.hint === "tracking" || error.hint === "direct_tracking" ? error.hint : "failed") : "saved" });
}

/** Admin: which lines go on the MobileSentrix drop-ship order (ticked = sent straight to the customer). */
export async function savePartsDirectLines(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("orderId") ?? "");
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  if (!UUID.test(id)) return toAdmin(locale, {});
  const lines = formData.getAll("direct").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0 && n < 1000);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_parts_order_direct", { p_order_id: id, p_lines: lines });
  if (error) console.error("parts direct", error.code, error.message);
  return toAdmin(locale, { order: error ? "direct_failed" : "direct_saved" });
}

/** Admin: whether new shipping orders are ticked for drop-ship from MobileSentrix. */
export async function savePartsDirectDefault(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_parts_ship_direct_default", { p_on: formData.get("on") === "on" });
  if (error) console.error("parts direct default", error.code, error.message);
  return toAdmin(locale, { order: error ? "direct_failed" : "direct_saved" });
}

/** Admin: send the invoice (with the PDF) to the customer again. */
export async function resendPartsInvoiceAction(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const id = String(formData.get("orderId") ?? "");
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  if (!UUID.test(id)) return toAdmin(locale, {});
  const ok = await resendPartsInvoice(id);
  return toAdmin(locale, { order: ok ? "resent" : "resend_failed" });
}

/** Admin: add or change a shipping carrier (prices in kr, free-shipping limit in EUR). */
export async function savePartsCarrier(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  if (!(await isAdmin())) return redirect({ href: "/", locale });
  const code = String(formData.get("code") ?? "").trim().toLowerCase();
  const name = String(formData.get("name") ?? "").trim().slice(0, 40);
  const kr = (k: string) => {
    const n = num(formData.get(k));
    return n === null || n < 0 || n > 10000 ? null : Math.round(n * 100);
  };
  const free = num(formData.get("freeFromEur"));
  const url = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return /^https:\/\/\S{3,290}$/.test(v) ? v : null;
  };
  if (!/^[a-z0-9_-]{2,20}$/.test(code) || !name) return toAdmin(locale, { carrier: "failed" });
  const tracking = url("trackingUrl");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_parts_carrier", {
    p_code: code, p_name: name, p_price_dk_ore: kr("priceDk"), p_price_eu_ore: kr("priceEu"),
    p_free_from_eur: free !== null && free > 0 ? free : null, p_active: formData.get("active") === "on",
    p_tracking_url: tracking && tracking.includes("{tracking}") ? tracking : null, p_booking_url: url("bookingUrl"),
  });
  if (error) console.error("parts carrier", error.code, error.message);
  return toAdmin(locale, { carrier: error ? (error.hint === "price" ? "price" : "failed") : "saved" });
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
  // A company in another EU country (reverse charge): VIES must confirm the
  // VAT number first; the answer is recorded and parts_place_order checks it.
  const country = String(formData.get("country") ?? "DK").toUpperCase();
  let vatNo: string | null = null;
  if (country !== "DK" && !isEuCountry(country)) return back("failed");
  // A private customer in another EU country needs no VAT number (Danish VAT).
  if (isEuCountry(country) && formData.get("buyerType") !== "private") {
    const check = await checkVatNumber(country, field("vatNo", 30));
    if (check.state !== "valid") return back(check.state === "invalid" ? "vat_invalid" : "vat_unavailable");
    const db = createServiceClient();
    const uid = (await getUserAccess())?.user.id;
    if (!db || !uid) return back("vat_unavailable");
    const rec = await db.rpc("parts_record_vat_check", { p_user: uid, p_vat_no: check.vatNo, p_valid: true, p_name: check.name, p_ref: check.ref });
    if (rec.error) {
      console.error("parts vat record", rec.error.code);
      return back("vat_unavailable");
    }
    vatNo = check.vatNo;
  }
  const { data, error } = await supabase.rpc("parts_place_order", {
    p_items: items,
    p_delivery: country !== "DK" || formData.get("delivery") === "shipping" ? "shipping" : "pickup",
    p_name: field("name", 120),
    p_phone: field("phone", 30),
    p_address: same ? field("billAddress", 200) : field("address", 200),
    p_postcode: same ? field("billPostcode", 10) : field("postcode", 10),
    p_city: same ? field("billCity", 100) : field("city", 100),
    p_email: field("email", 200) || null,
    p_bill_address: field("billAddress", 200) || null,
    p_bill_postcode: field("billPostcode", 10) || null,
    p_bill_city: field("billCity", 100) || null,
    p_company: field("company", 160) || null,
    p_cvr: field("cvr", 20).replace(/\D/g, "").slice(0, 8) || null,
    p_country: country,
    p_vat_no: vatNo,
    p_carrier: String(formData.get("carrier") ?? "").trim().slice(0, 20) || null,
  });
  if (error || typeof data !== "string") {
    console.error("parts place", error?.code, error?.message);
    return back(error?.code === "P0003" ? "stock" : error?.code === "P0004" ? "eu_limit" : error?.code === "23514" ? (vatNo ? "vat_invalid" : "details") : "failed");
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

// ---------------------------------------------------------------------------
// Returns
// ---------------------------------------------------------------------------

const RETURN_REASONS = ["wrong", "faulty", "changed_mind"] as const;

/** Customer: ask to return parts of their order (items, reason, comment, up to 3 photos). */
export async function requestPartsReturn(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const orderId = String(formData.get("orderId") ?? "");
  if (!UUID.test(orderId)) return redirect({ href: "/parts/order", locale });
  const back = (query: Record<string, string>) => redirect({ href: { pathname: "/parts/order", query: { id: orderId, ...query } }, locale });
  const reason = String(formData.get("reason") ?? "");
  if (!(RETURN_REASONS as readonly string[]).includes(reason)) return back({ ret: "1", rerr: "reason" });
  const items = [...formData.entries()]
    .filter(([k]) => /^qty_\d{1,3}$/.test(k))
    .map(([k, v]) => ({ line: Number(k.slice(4)), qty: Math.max(0, Math.min(20, Math.floor(Number(v) || 0))) }))
    .filter((i) => i.qty > 0);
  if (!items.length) return back({ ret: "1", rerr: "qty" });
  // Check the photos before anything is stored.
  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > RETURN_PHOTOS) return back({ ret: "1", rerr: "photos" });
  const photos: { bytes: Uint8Array; type: keyof typeof TASK_PHOTO_TYPES }[] = [];
  for (const f of files) {
    const type = f.type as keyof typeof TASK_PHOTO_TYPES;
    if (!(type in TASK_PHOTO_TYPES) || f.size > TASK_PHOTO_MAX) return back({ ret: "1", rerr: "photos" });
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!looksLikeImage(bytes, type)) return back({ ret: "1", rerr: "photos" });
    photos.push({ bytes, type });
  }
  const supabase = await createClient();
  const { data: returnId, error } = await supabase.rpc("parts_request_return", {
    p_order: orderId, p_items: items, p_reason: reason, p_comment: String(formData.get("comment") ?? "").slice(0, 1000) || null,
  });
  if (error || typeof returnId !== "string") {
    console.error("parts return request", error?.code, error?.hint);
    return back({ ret: "1", rerr: error?.hint === "window" ? "window" : error?.hint === "qty" ? "qty" : "failed" });
  }
  const paths: string[] = [];
  for (const [i, p] of photos.entries()) {
    const path = `returns/${returnId}/p${i + 1}-${Date.now().toString(36)}.${TASK_PHOTO_TYPES[p.type]}`;
    const up = await supabase.storage.from("parts-returns").upload(path, p.bytes, { contentType: p.type });
    if (up.error) console.error("parts return photo", up.error.message);
    else paths.push(path);
  }
  let photoProblem = paths.length < photos.length;
  if (paths.length) {
    const set = await supabase.rpc("set_parts_return_photos", { p_return: returnId, p_paths: paths });
    if (set.error) {
      console.error("parts return photos", set.error.code);
      photoProblem = true;
    }
  }
  after(() => sendReturnMails(returnId));
  revalidatePath(`/${locale}/admin/parts`);
  return back(photoProblem ? { returned: "1", photos: "failed" } : { returned: "1" });
}

/** Admin: approve / reject, mark received with the refund, close, supplier tick, or pay the refund. */
export async function updatePartsReturn(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const returnId = String(formData.get("returnId") ?? "");
  const action = String(formData.get("action") ?? "");
  if (!UUID.test(returnId) || !(await isAdmin())) return toAdmin(locale, { ret: "failed" });
  const supabase = await createClient();
  if (action === "refund") {
    const { data, error } = await supabase.rpc("admin_parts_return_refund_quote", { p_return: returnId });
    const quote = (data as { refund_ore: number; payment_reference: string; return_reference: string; room_ore: number }[] | null)?.[0];
    if (error || !quote) {
      console.error("parts return quote", error?.code);
      return toAdmin(locale, { ret: "no_payment" });
    }
    const result = await refundPartsReturn(returnId, quote);
    if (result === "refunded") after(() => sendReturnMails(returnId));
    return toAdmin(locale, { ret: result });
  }
  if (!["approve", "reject", "received", "close", "supplier_done", "supplier_undo"].includes(action)) return toAdmin(locale, { ret: "failed" });
  const kr = num(formData.get("refundKr"));
  const { error } = await supabase.rpc("admin_parts_return_update", {
    p_return: returnId, p_action: action, p_note: String(formData.get("note") ?? "").slice(0, 1000) || null,
    p_refund_ore: kr === null ? null : Math.round(kr * 100), p_refund_shipping: formData.get("refundShipping") === "on",
  });
  if (error) {
    console.error("parts return update", action, error.code);
    return toAdmin(locale, { ret: error.hint === "amount" ? "amount" : "failed" });
  }
  if (action === "approve" || action === "reject") after(() => sendReturnMails(returnId));
  return toAdmin(locale, { ret: "saved" });
}

/** Admin: show or hide the parts webshop for customers (one button). */
export async function setPartsShopVisible(formData: FormData): Promise<void> {
  const locale = toLocale(formData.get("locale"));
  const back = formData.get("back") === "dashboard" ? "/admin" : "/admin/parts";
  if (!(await isAdmin())) return redirect({ href: "/login", locale });
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_parts_shop_enabled", { p_enabled: formData.get("visible") === "true" });
  if (error) console.error("parts visibility", error.code);
  updateTag(SETTINGS_TAG);
  revalidatePath(`/${locale}${back}`);
  revalidatePath(`/${locale}/parts`);
  return redirect({ href: { pathname: back, query: { shop: error ? "0" : "1" } }, locale });
}
