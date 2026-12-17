import "server-only";
import { getTranslations } from "next-intl/server";
import { SITE } from "@/lib/site";
import { sendEmail } from "@/lib/notify/email";
import { createServiceClient } from "@/lib/supabase/service";
import { type InvoiceData, type InvoiceLabels, renderInvoice } from "./invoice";

// E-mails for parts orders, sent after MobilePay has confirmed the payment:
// an order confirmation (customer and admins) once the money is reserved,
// and the invoice once it has been taken. The database hands out each e-mail
// once (parts_mail_claim); a failed send is handed back for a later try.

type Db = NonNullable<ReturnType<typeof createServiceClient>>;
type OrderRow = {
  id: string; reference: string; customer_id: string; delivery: "pickup" | "shipping"; contact_name: string; contact_phone: string;
  contact_email: string | null; bill_address: string | null; bill_postcode: string | null; bill_city: string | null;
  buyer_company: string | null; buyer_cvr: string | null; ship_address: string | null; ship_postcode: string | null; ship_city: string | null;
  shipping_ore: number; total_ore: number; invoice_no: number | null; invoiced_at: string | null; created_at: string;
  vat_bp: number | null; shipping_carrier: string | null; reverse_charge: boolean; buyer_vat_no: string | null;
};
const ORDER_COLS = "id, reference, customer_id, delivery, contact_name, contact_phone, contact_email, bill_address, bill_postcode, bill_city, buyer_company, buyer_cvr, ship_address, ship_postcode, ship_city, shipping_ore, total_ore, invoice_no, invoiced_at, created_at, vat_bp, shipping_carrier, reverse_charge, buyer_vat_no";

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://repairnearme.dk").replace(/\/$/, "");
}

export async function invoiceLabels(locale: "da" | "en"): Promise<InvoiceLabels> {
  const t = await getTranslations({ locale, namespace: "PartsInvoice" });
  const keys = ["invoice", "orderConfirmation", "invoiceNo", "date", "order", "seller", "buyer", "cvr", "item", "qty", "unitEx",
    "amountEx", "shipping", "pickup", "subtotalEx", "vat", "total", "paid", "reverseCharge", "vatNo", "creditNote", "creditNoteNo", "creditFor",
    "refunded", "adjustment"] as const;
  return Object.fromEntries(keys.map((k) => [k, t(k)])) as InvoiceLabels;
}

/** Everything the invoice needs, read with the given client (the customer's own, or the service client). */
export async function loadInvoiceData(db: Pick<Db, "from">, orderId: string, locale: "da" | "en"): Promise<{ order: OrderRow; data: InvoiceData } | null> {
  const [o, items, settings] = await Promise.all([
    db.from("parts_orders").select(ORDER_COLS).eq("id", orderId).maybeSingle(),
    db.from("parts_order_items").select("line, name, sku, quantity, unit_price_ore").eq("order_id", orderId).order("line"),
    db.from("parts_shop_settings").select("vat_bp").maybeSingle(),
  ]);
  const order = o.data as OrderRow | null;
  if (!order) return null;
  const day = (iso: string) => new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "long", timeZone: "Europe/Copenhagen" }).format(new Date(iso));
  const c = SITE.company;
  return {
    order,
    data: {
      invoiceNo: order.invoice_no, date: day(order.invoiced_at ?? order.created_at), orderRef: order.reference, delivery: order.delivery,
      seller: { name: c.name, cvr: c.cvr, street: c.street, postcode: c.postcode, city: c.city, phone: c.phone },
      buyer: {
        name: order.contact_name, company: order.buyer_company, cvr: order.buyer_cvr, email: order.contact_email, phone: order.contact_phone,
        street: order.bill_address ?? order.ship_address, postcode: order.bill_postcode ?? order.ship_postcode, city: order.bill_city ?? order.ship_city,
      },
      lines: ((items.data ?? []) as { name: string; sku: string | null; quantity: number; unit_price_ore: number }[])
        .map((i) => ({ name: i.name, sku: i.sku, qty: i.quantity, unitInclOre: i.unit_price_ore })),
      shippingInclOre: order.shipping_ore,
      // The rate the order was charged with; older orders: the shop setting (customers may not read it), else Danish VAT.
      vatBp: order.vat_bp ?? (settings.data as { vat_bp: number } | null)?.vat_bp ?? 2500,
      carrier: order.delivery === "shipping" ? order.shipping_carrier : null,
      reverseCharge: order.reverse_charge && order.buyer_vat_no ? { sellerVatNo: `DK${c.cvr}`, buyerVatNo: order.buyer_vat_no } : null,
    },
  };
}

async function customerContact(db: Db, order: OrderRow): Promise<{ email: string | null; locale: "da" | "en" }> {
  const [{ data: profile }, { data: user }] = await Promise.all([
    db.from("profiles").select("preferred_locale").eq("id", order.customer_id).maybeSingle(),
    db.auth.admin.getUserById(order.customer_id),
  ]);
  return { email: order.contact_email ?? user.user?.email ?? null, locale: profile?.preferred_locale === "en" ? "en" : "da" };
}

export async function adminEmails(db: Db): Promise<string[]> {
  const { data } = await db.from("user_roles").select("user_id").eq("role_code", "admin");
  const users = await Promise.all((data ?? []).map((r) => db.auth.admin.getUserById(String(r.user_id))));
  return [...new Set(users.map((u) => u.data.user?.email).filter((e): e is string => Boolean(e)))];
}

async function send(db: Db, orderId: string, kind: "confirmation" | "invoice"): Promise<void> {
  const { data: claimed, error } = await db.rpc("parts_mail_claim", { p_order: orderId, p_kind: kind });
  if (error) {
    console.error("parts mail claim", kind, error.code);
    return;
  }
  if (claimed === null || claimed === undefined) return;
  const base = await db.from("parts_orders").select("customer_id, contact_email").eq("id", orderId).maybeSingle();
  const who = await customerContact(db, { ...(base.data as OrderRow) });
  const loaded = await loadInvoiceData(db, orderId, who.locale);
  if (!loaded || !who.email) {
    console.error("parts mail", kind, loaded ? "no customer e-mail" : "order missing");
    return;
  }
  const t = await getTranslations({ locale: who.locale, namespace: "PartsInvoice" });
  const doc = renderInvoice(loaded.data, await invoiceLabels(who.locale), who.locale);
  const link = `${siteUrl()}/${who.locale}/parts/order?id=${orderId}`;
  const intro = kind === "invoice" ? t("invoiceIntro", { name: loaded.order.contact_name }) : t("confirmIntro", { name: loaded.order.contact_name });
  const outro = `${t("seeOrder")}: ${link}`;
  const subject = kind === "invoice" ? t("invoiceSubject", { no: String(loaded.order.invoice_no ?? claimed) }) : t("confirmSubject", { ref: loaded.order.reference });
  const html = doc.html.replace('<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff">',
    `<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff"><p>${escapeHtml(intro)}</p>`)
    .replace("</div></body>", `<p><a href="${link}">${escapeHtml(t("seeOrder"))}</a></p></div></body>`);
  const result = await sendEmail(who.email, subject, `${intro}\n\n${doc.text}\n\n${outro}`, html);
  if (result.status !== "sent") {
    console.error("parts mail", kind, result.status, result.error);
    await db.rpc("parts_mail_unclaim", { p_order: orderId, p_kind: kind });
    return;
  }
  if (kind === "confirmation") {
    // A short notice to the admins, in Danish (the shop's language).
    const ta = await getTranslations({ locale: "da", namespace: "PartsInvoice" });
    const text = ta("adminText", { ref: loaded.order.reference, name: loaded.order.contact_name, total: (loaded.order.total_ore / 100).toFixed(2), delivery: loaded.order.delivery === "shipping" ? ta("shipping") : ta("pickup") })
      + `\n\n${siteUrl()}/da/admin/parts`;
    for (const to of await adminEmails(db)) {
      const r = await sendEmail(to, ta("adminSubject", { ref: loaded.order.reference }), text);
      if (r.status !== "sent") console.error("parts admin mail", r.status, r.error);
    }
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Sends whatever e-mail the order is due (confirmation, invoice). Safe to call again and again. */
export async function sendPartsMails(orderId: string): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  try {
    await send(db, orderId, "confirmation");
    await send(db, orderId, "invoice");
  } catch (e) {
    console.error("parts mail", e instanceof Error ? e.message : "error");
  }
}

// ---------------------------------------------------------------------------
// Returns: e-mails on request, decision and refund (each once, claimed in the
// database), and the credit note for a refunded return.
// ---------------------------------------------------------------------------

type ReturnRow = {
  id: string; reference: string; order_id: string; status: string; reason: string; admin_note: string | null;
  refund_ore: number | null; refund_shipping: boolean; credit_no: number | null; refunded_at: string | null;
  items: { line: number; quantity: number }[];
};
const RETURN_COLS = "id, reference, order_id, status, reason, admin_note, refund_ore, refund_shipping, credit_no, refunded_at, items:parts_return_items(line, quantity)";

/** Credit note for a refunded return: the returned items (and shipping, if refunded), then any difference to the refund. */
export async function loadCreditData(db: Pick<Db, "from">, returnId: string, locale: "da" | "en") {
  const { data } = await db.from("parts_returns").select(RETURN_COLS).eq("id", returnId).maybeSingle();
  const ret = data as ReturnRow | null;
  if (!ret || ret.status !== "refunded" || !ret.credit_no || ret.refund_ore === null) return null;
  const loaded = await loadInvoiceData(db, ret.order_id, locale);
  if (!loaded) return null;
  const qty = new Map(ret.items.map((i) => [i.line, i.quantity]));
  const { data: lines } = await db.from("parts_order_items").select("line, name, sku, unit_price_ore").eq("order_id", ret.order_id).order("line");
  const items = ((lines ?? []) as { line: number; name: string; sku: string | null; unit_price_ore: number }[])
    .filter((l) => qty.has(l.line)).map((l) => ({ name: l.name, sku: l.sku, qty: qty.get(l.line) as number, unitInclOre: l.unit_price_ore }));
  const shipping = ret.refund_shipping ? loaded.data.shippingInclOre : 0;
  const diff = ret.refund_ore - items.reduce((n, i) => n + i.unitInclOre * i.qty, 0) - shipping;
  const labels = await invoiceLabels(locale);
  const day = new Intl.DateTimeFormat(locale === "da" ? "da-DK" : "en-GB", { dateStyle: "long", timeZone: "Europe/Copenhagen" }).format(new Date(ret.refunded_at ?? Date.now()));
  const credit: InvoiceData = {
    ...loaded.data, date: day, shippingInclOre: shipping,
    lines: diff ? [...items, { name: labels.adjustment ?? "", sku: null, qty: 1, unitInclOre: diff }] : items,
    credit: { no: ret.credit_no, invoiceNo: loaded.order.invoice_no, returnRef: ret.reference },
  };
  return { ret, order: loaded.order, data: credit, labels };
}

async function sendReturn(db: Db, returnId: string, kind: "request" | "decision" | "refund"): Promise<void> {
  const { data: claimed, error } = await db.rpc("parts_return_mail_claim", { p_return: returnId, p_kind: kind });
  if (error) {
    console.error("parts return mail claim", kind, error.code);
    return;
  }
  if (claimed !== true) return;
  const unclaim = () => db.rpc("parts_return_mail_unclaim", { p_return: returnId, p_kind: kind });
  const { data } = await db.from("parts_returns").select(RETURN_COLS).eq("id", returnId).maybeSingle();
  const ret = data as ReturnRow | null;
  const { data: o } = ret ? await db.from("parts_orders").select(ORDER_COLS).eq("id", ret.order_id).maybeSingle() : { data: null };
  const order = o as OrderRow | null;
  if (!ret || !order) return;
  const who = await customerContact(db, order);
  if (!who.email) {
    console.error("parts return mail", kind, "no customer e-mail");
    return;
  }
  const t = await getTranslations({ locale: who.locale, namespace: "PartsReturns" });
  const link = `${siteUrl()}/${who.locale}/parts/order?id=${order.id}`;
  const c = SITE.company;
  const vars = { ref: ret.reference, order: order.reference, name: order.contact_name };
  let subject: string;
  let text: string;
  let html: string | undefined;
  if (kind === "request") {
    subject = t("mail.requestSubject", vars);
    text = t("mail.requestText", vars);
  } else if (kind === "decision") {
    const approved = ret.status !== "rejected";
    subject = t(approved ? "mail.approvedSubject" : "mail.rejectedSubject", vars);
    text = approved
      ? t("mail.approvedText", { ...vars, address: `${c.name}, ${c.street}, ${c.postcode} ${c.city}` })
      : t("mail.rejectedText", vars);
    if (ret.admin_note) text += `\n\n${t("note")}: ${ret.admin_note}`;
  } else {
    const credit = await loadCreditData(db, returnId, who.locale);
    if (!credit) {
      await unclaim();
      return;
    }
    const doc = renderInvoice(credit.data, credit.labels, who.locale);
    subject = t("mail.refundSubject", { ...vars, no: String(ret.credit_no) });
    text = `${t("mail.refundText", { ...vars, amount: ((ret.refund_ore ?? 0) / 100).toFixed(2) })}\n\n${doc.text}`;
    html = doc.html.replace('<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff">',
      `<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff"><p>${escapeHtml(t("mail.refundText", { ...vars, amount: ((ret.refund_ore ?? 0) / 100).toFixed(2) }))}</p>`);
  }
  text += `\n\n${t("seeOrder")}: ${link}`;
  const result = await sendEmail(who.email, subject, text, html);
  if (result.status !== "sent") {
    console.error("parts return mail", kind, result.status, result.error);
    await unclaim();
    return;
  }
  if (kind === "request") {
    const ta = await getTranslations({ locale: "da", namespace: "PartsReturns" });
    const body = `${ta("mail.adminText", vars)}\n\n${siteUrl()}/da/admin/parts#returns`;
    for (const to of await adminEmails(db)) {
      const r = await sendEmail(to, ta("mail.adminSubject", vars), body);
      if (r.status !== "sent") console.error("parts return admin mail", r.status, r.error);
    }
  }
}

/** Sends whatever e-mail a return is due. Safe to call again and again. */
export async function sendReturnMails(returnId: string): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  try {
    for (const kind of ["request", "decision", "refund"] as const) await sendReturn(db, returnId, kind);
  } catch (e) {
    console.error("parts return mail", e instanceof Error ? e.message : "error");
  }
}
