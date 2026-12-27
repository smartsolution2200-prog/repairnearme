import "server-only";
import { after } from "next/server";
import { sendPartsMails } from "./mail";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { toE164 } from "@/lib/notify/sms-text";
import { MobilePayError, cancelPayment, capturePayment, createPayment, credentials, getPayment, refundPayment } from "@/lib/payments/mobilepay";
import { toMobilePayPhone, toPaymentState } from "@/lib/payments/mobilepay-core";
import { isAccessoryCategory, isOwnProduct, OWN_PREFIX } from "./accessories";
import { fetchCategories, fetchCategoryProducts, fetchProduct, SupplierError } from "./supplier";
import type { SupplierProduct } from "./core";
import { plainDescription } from "./product-text";

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://repairnearme.dk").replace(/\/$/, "");
}

function productRow(p: SupplierProduct, now: string) {
  return {
    supplier_id: p.supplierId, sku: p.sku, name: p.name, category_ids: p.categoryIds, manufacturer: p.manufacturer,
    model: p.model, image_url: p.imageUrl, cost_cents: p.costCents, in_stock: p.inStock, quantity: p.quantity,
    active: true, synced_at: now, description: plainDescription(p.descriptionHtml, p.name), details: p.details,
  };
}

const RUNNING = "running since ";

/** True while a sync note says one started less than 30 minutes ago. */
export function isSyncRunning(note: string | null | undefined, now = Date.now()): boolean {
  const n = String(note ?? "");
  return n.startsWith(RUNNING) && now - Date.parse(n.slice(RUNNING.length)) < 30 * 60_000;
}

/** Marks a sync as running; false when one started less than 30 minutes ago. */
export async function markSyncStarted(): Promise<boolean> {
  const db = createServiceClient();
  if (!db) return false;
  const { data } = await db.from("parts_shop_settings").select("last_sync_note").maybeSingle();
  const note = String(data?.last_sync_note ?? "");
  if (isSyncRunning(note)) return false;
  await db.from("parts_shop_settings").update({ last_sync_note: RUNNING + new Date().toISOString() }).eq("id", true);
  return true;
}

/**
 * Copies MobileSentrix's categories and the products of the selected
 * categories. Products not seen in a complete run are switched off.
 */
export async function syncCatalogue(): Promise<{ ok: boolean; note: string }> {
  const db = createServiceClient();
  if (!db) return { ok: false, note: "server key missing" };
  const started = new Date().toISOString();
  let note: string;
  let ok = false;
  try {
    const { data: ticked } = await db.from("parts_categories").select("id").eq("selected", true);
    const cats = await fetchCategories(3, new Set((ticked ?? []).map((c) => String(c.id)).filter((id) => !isAccessoryCategory(id))));
    for (let i = 0; i < cats.length; i += 500) {
      const { error } = await db.from("parts_categories").upsert(
        cats.slice(i, i + 500).map((c) => ({ id: c.id, parent_id: c.parentId, name: c.name, depth: c.depth, position: c.position, image_url: c.imageUrl ?? null, synced_at: started })),
        { onConflict: "id" });
      if (error) throw new Error(`categories ${error.code}`);
    }
    const { data: selected } = await db.from("parts_categories").select("id").eq("selected", true);
    const merged = new Map<string, SupplierProduct>();
    // A category the supplier refuses is skipped (and named in the note) instead of
    // stopping the whole fetch; parts are then not switched off this time.
    const skipped: string[] = [];
    for (const c of selected ?? []) {
      if (isAccessoryCategory(String(c.id))) continue; // not from MobileSentrix
      let found: SupplierProduct[];
      try {
        found = await fetchCategoryProducts(String(c.id));
      } catch (e) {
        if (!(e instanceof SupplierError) || e.status === 401 || e.status === 403) throw e;
        skipped.push(String(c.id));
        continue;
      }
      for (const p of found) {
        const old = merged.get(p.supplierId);
        merged.set(p.supplierId, old ? { ...p, categoryIds: [...new Set([...old.categoryIds, ...p.categoryIds])] } : p);
      }
    }
    const rows = [...merged.values()].map((p) => productRow(p, started));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from("parts_products").upsert(rows.slice(i, i + 500), { onConflict: "supplier_id" });
      if (error) throw new Error(`products ${error.code}`);
    }
    if (!skipped.length) await db.from("parts_products").update({ active: false }).lt("synced_at", started).eq("active", true).not("supplier_id", "like", `${OWN_PREFIX}%`);
    note = `${cats.length} categories, ${rows.length} products${skipped.length ? `, skipped ${skipped.length}: ${skipped.slice(0, 10).join(" ")}` : ""}`;
    ok = true;
  } catch (e) {
    note = `failed: ${e instanceof Error ? e.message : "error"}`;
    console.error("parts sync", note);
  }
  await db.from("parts_shop_settings").update({ last_sync_at: new Date().toISOString(), last_sync_note: note.slice(0, 300) }).eq("id", true);
  return { ok, note };
}

/**
 * Reads the products live from MobileSentrix and stores their stock and price,
 * so an order is only placed for parts they really have. Returns false when
 * MobileSentrix could not be asked (then we do not sell). Accessories are not
 * theirs; the money is only reserved until the shop sends them.
 */
export async function refreshProducts(productIds: string[]): Promise<boolean> {
  const db = createServiceClient();
  if (!db || !productIds.length) return false;
  const { data } = await db.from("parts_products").select("id, supplier_id, category_ids").in("id", productIds);
  try {
    const now = new Date().toISOString();
    for (const row of data ?? []) {
      if (isOwnProduct(String(row.supplier_id))) continue;
      const p = await fetchProduct(String(row.supplier_id));
      if (!p) {
        await db.from("parts_products").update({ in_stock: false, synced_at: now }).eq("id", row.id);
        continue;
      }
      const cats = [...new Set([...(row.category_ids as string[]), ...p.categoryIds])];
      await db.from("parts_products").update({ ...productRow({ ...p, categoryIds: cats }, now) }).eq("id", row.id);
    }
    return true;
  } catch (e) {
    console.error("parts live check", e instanceof SupplierError ? e.message : "error");
    return false;
  }
}

type PayRow = { id: string; order_id: string; reference: string; msn: string; credential_set: string; environment: string; amount_ore: number; state: string; captured_ore: number; refunded_ore: number; redirect_url: string | null; method: string };
const PAY_COLS = "id, order_id, reference, msn, credential_set, environment, amount_ore, state, captured_ore, refunded_ore, redirect_url, method";

/** Reads a parts payment back from MobilePay and stores it (the only way its state changes). */
export async function syncPartsPayment(reference: string): Promise<{ state: string; orderId: string } | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data } = await db.from("parts_order_payments").select(PAY_COLS).eq("reference", reference).maybeSingle();
  const row = data as PayRow | null;
  if (!row) return null;
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds || creds.env !== row.environment) return { state: row.state, orderId: row.order_id };
  try {
    const { state, amounts } = toPaymentState(await getPayment(creds, reference));
    await db.rpc("record_parts_payment_state", {
      p_reference: reference, p_state: state, p_authorized: amounts.authorized, p_captured: amounts.captured,
      p_refunded: amounts.refunded, p_cancelled: amounts.cancelled, p_error: null,
    });
    // Reserved or taken: send the order confirmation / invoice e-mail (once each), after the response.
    if (state === "authorized" || state === "captured") after(() => sendPartsMails(row.order_id));
    return { state, orderId: row.order_id };
  } catch (e) {
    if (e instanceof MobilePayError && e.status === 404 && row.state === "created") {
      await db.rpc("record_parts_payment_state", { p_reference: reference, p_state: "failed", p_authorized: 0, p_captured: 0, p_refunded: 0, p_cancelled: 0, p_error: "not found at MobilePay" });
      return { state: "failed", orderId: row.order_id };
    }
    console.error("parts payment sync", e instanceof Error ? e.message : "error");
    return { state: row.state, orderId: row.order_id };
  }
}

type Quote = { payable: boolean; reason: string | null; amount_ore: number | null; msn: string | null; credential_set: string | null; partner_id: string; order_reference: string; live_payment_id: string | null };

/** Customer: start (or resume) MobilePay/card payment for their order. */
export async function beginPartsPayment(orderId: string, locale: string, method: "wallet" | "card"): Promise<{ url: string } | { reason: string }> {
  const supabase = await createClient();
  const db = createServiceClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.rpc("parts_payment_quote", { p_order_id: orderId });
    const q = (data as Quote[] | null)?.[0];
    if (error || !q) return { reason: "error" };
    if (!q.payable && q.reason === "live_payment" && q.live_payment_id && db) {
      const { data: live } = await db.from("parts_order_payments").select(PAY_COLS).eq("id", q.live_payment_id).maybeSingle();
      const row = live as PayRow | null;
      if (row?.state === "created") {
        const synced = await syncPartsPayment(row.reference);
        if (synced?.state === "created" && row.method === method && row.redirect_url) return { url: row.redirect_url };
        if (synced?.state === "created") {
          const creds = await credentials(row.credential_set, row.msn);
          if (creds) await cancelPayment(creds, row.reference).catch(() => undefined);
          await db.rpc("record_parts_payment_state", { p_reference: row.reference, p_state: "cancelled", p_authorized: 0, p_captured: 0, p_refunded: 0, p_cancelled: 0, p_error: "switched method" });
        }
        continue;
      }
      return { reason: "live" };
    }
    if (!q.payable || !q.amount_ore || !q.msn || !q.credential_set) return { reason: q.reason ?? "error" };
    const creds = await credentials(q.credential_set, q.msn);
    if (!creds || !db) return { reason: "not_configured" };
    const { data: order } = await supabase.from("parts_orders").select("contact_phone").eq("id", orderId).maybeSingle();
    const { data: user } = await supabase.auth.getUser();
    const reference = `rnmp-${q.order_reference.toLowerCase().replace(/[^a-z0-9]/g, "")}-${Date.now().toString(36)}`;
    const ins = await db.from("parts_order_payments").insert({
      order_id: orderId, partner_id: q.partner_id, reference, msn: q.msn, credential_set: q.credential_set,
      environment: creds.env, amount_ore: q.amount_ore, created_by: user.user?.id ?? null, method,
    });
    if (ins.error) return { reason: ins.error.code === "23505" ? "live" : "error" };
    let url: string | undefined;
    try {
      const res = await createPayment(creds, {
        reference, amountOre: q.amount_ore, method,
        returnUrl: `${siteUrl()}/api/payments/mobilepay/return?ref=${reference}&locale=${locale}`,
        description: `${locale === "da" ? "Reservedele" : "Spare parts"} ${q.order_reference}`,
        phone: toMobilePayPhone(toE164(String(order?.contact_phone ?? ""))),
      });
      url = res.redirectUrl;
    } catch (e) {
      console.error("parts payment create", e instanceof Error ? e.message : "error");
    }
    if (!url) {
      await db.rpc("record_parts_payment_state", { p_reference: reference, p_state: "failed", p_authorized: 0, p_captured: 0, p_refunded: 0, p_cancelled: 0, p_error: "create failed" });
      return { reason: "error" };
    }
    await db.from("parts_order_payments").update({ redirect_url: url }).eq("reference", reference);
    return { url };
  }
  return { reason: "error" };
}

/** Admin: take the reserved money (parts sent / ready) or give it back (cancel). */
export async function settlePartsPayment(orderId: string, op: "capture" | "release"): Promise<boolean> {
  const db = createServiceClient();
  if (!db) return false;
  const { data } = await db.from("parts_order_payments").select(PAY_COLS).eq("order_id", orderId).in("state", ["created", "authorized", "captured"]).maybeSingle();
  const row = data as PayRow | null;
  if (!row) return op === "release";
  const synced = await syncPartsPayment(row.reference);
  const state = synced?.state ?? row.state;
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds) return false;
  try {
    if (op === "capture") {
      if (state === "captured") return true;
      if (state !== "authorized") return false;
      await capturePayment(creds, row.reference, row.amount_ore);
    } else if (state === "authorized" || state === "created") {
      await cancelPayment(creds, row.reference);
    } else if (state === "captured" && row.captured_ore > row.refunded_ore) {
      await refundPayment(creds, row.reference, row.captured_ore - row.refunded_ore);
    }
  } catch (e) {
    console.error(`parts ${op}`, e instanceof Error ? e.message : "error");
    await syncPartsPayment(row.reference);
    return false;
  }
  await syncPartsPayment(row.reference);
  return true;
}

/**
 * Admin: pay a received return back over MobilePay on the order's captured
 * payment. The return is only marked refunded once MobilePay's own figures
 * (read back right after) show the money went back; otherwise the error is
 * kept on the return and it stays open. `quote` comes from
 * admin_parts_return_refund_quote, which only admins may call.
 */
export async function refundPartsReturn(returnId: string, quote: { refund_ore: number; payment_reference: string; return_reference: string; room_ore: number }): Promise<"refunded" | "failed"> {
  const db = createServiceClient();
  if (!db) return "failed";
  const fail = async (msg: string) => {
    await db.rpc("parts_return_record_refund", { p_return: returnId, p_error: msg });
    return "failed" as const;
  };
  const { data } = await db.from("parts_order_payments").select(PAY_COLS).eq("reference", quote.payment_reference).maybeSingle();
  const row = data as PayRow | null;
  if (!row) return fail("no captured payment");
  const creds = await credentials(row.credential_set, row.msn);
  if (!creds || creds.env !== row.environment) return fail("MobilePay is not set up for this payment");
  // Already sent earlier (e.g. the page was reloaded): just read it back.
  await syncPartsPayment(row.reference);
  const first = await db.rpc("parts_return_record_refund", { p_return: returnId, p_error: null });
  if (first.data) return "refunded";
  if (quote.refund_ore > quote.room_ore) return fail("refund is more than what is left on the payment");
  try {
    // One idempotency key per return: a retry never refunds twice.
    await refundPayment(creds, row.reference, quote.refund_ore, `${row.reference}-${quote.return_reference.toLowerCase()}`);
  } catch (e) {
    console.error("parts return refund", e instanceof Error ? e.message : "error");
    await syncPartsPayment(row.reference);
    return fail(e instanceof MobilePayError ? `MobilePay: ${e.message}`.slice(0, 300) : "MobilePay could not be reached");
  }
  await syncPartsPayment(row.reference);
  const done = await db.rpc("parts_return_record_refund", { p_return: returnId, p_error: null });
  return done.data ? "refunded" : "failed";
}
