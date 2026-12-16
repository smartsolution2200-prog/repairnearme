/**
 * Parts invoice: amounts and the e-mail/print version. Pure functions (no Next
 * or Supabase imports) so they can be unit tested. Shop prices are stored
 * incl. VAT; the ex-VAT amounts and the VAT are worked out from the VAT rate
 * the order was charged with (vat_bp, 2500 = 25 %). A reverse-charge order
 * (EU company) has vat_bp 0 and ex-VAT prices; the invoice then says so and
 * shows both VAT numbers. A credit note (return refund) uses the same layout.
 */

/** Kroner, always with two decimals on an invoice. */
const formatKr = (ore: number, locale: string) =>
  new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", { style: "currency", currency: "DKK", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ore / 100);

export type InvoiceLine = { name: string; sku: string | null; qty: number; unitInclOre: number };
export type Party = { name: string; company?: string | null; cvr?: string | null; street?: string | null; postcode?: string | null; city?: string | null; email?: string | null; phone?: string | null };
export type InvoiceData = {
  invoiceNo: number | null; date: string; orderRef: string; delivery: "pickup" | "shipping";
  seller: Party; buyer: Party; lines: InvoiceLine[]; shippingInclOre: number; vatBp: number;
  /** Carrier name shown with the shipping line (e.g. UPS). */
  carrier?: string | null;
  /** EU reverse charge: both VAT numbers (e.g. DK39832860, DE123456789). */
  reverseCharge?: { sellerVatNo: string; buyerVatNo: string } | null;
  /** Credit note for a return: its own number and the invoice it credits. */
  credit?: { no: number; invoiceNo: number | null; returnRef: string } | null;
};
export type InvoiceLabels = {
  invoice: string; orderConfirmation: string; invoiceNo: string; date: string; order: string; seller: string; buyer: string;
  cvr: string; item: string; qty: string; unitEx: string; amountEx: string; shipping: string; pickup: string;
  subtotalEx: string; vat: string; total: string; paid: string;
  reverseCharge?: string; vatNo?: string; creditNote?: string; creditNoteNo?: string; creditFor?: string; refunded?: string; adjustment?: string;
};

export const exVat = (incl: number, vatBp: number) => Math.round((incl * 10000) / (10000 + vatBp));

/** Line and total amounts; the VAT is the total incl. VAT minus the total ex VAT. */
export function invoiceTotals(lines: InvoiceLine[], shippingInclOre: number, vatBp: number) {
  const rows = lines.map((l) => ({ ...l, unitExOre: exVat(l.unitInclOre, vatBp), amountInclOre: l.unitInclOre * l.qty }));
  const totalOre = rows.reduce((n, r) => n + r.amountInclOre, 0) + shippingInclOre;
  const totalExOre = exVat(totalOre, vatBp);
  const shippingExOre = exVat(shippingInclOre, vatBp);
  return {
    rows: rows.map((r) => ({ ...r, amountExOre: exVat(r.amountInclOre, vatBp) })),
    shippingExOre,
    subtotalExOre: totalExOre - shippingExOre,
    totalExOre,
    vatOre: totalOre - totalExOre,
    totalOre,
  };
}

const esc = (s: string | number | null | undefined) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function partyLines(p: Party, l: InvoiceLabels): string[] {
  return [p.company ?? "", p.company ? p.name : p.name, p.cvr ? `${l.cvr} ${p.cvr}` : "", p.street ?? "",
    [p.postcode, p.city].filter(Boolean).join(" "), p.email ?? "", p.phone ?? ""].filter((x, i, a) => x && a.indexOf(x) === i);
}

/** Invoice (or order confirmation, when invoiceNo is null) as an HTML e-mail and a plain-text version. */
export function renderInvoice(d: InvoiceData, l: InvoiceLabels, locale: string): { html: string; text: string; title: string } {
  const t = invoiceTotals(d.lines, d.shippingInclOre, d.vatBp);
  const kr = (o: number) => formatKr(o, locale);
  const title = d.credit ? `${l.creditNote ?? "Credit note"} ${d.credit.no}` : d.invoiceNo ? `${l.invoice} ${d.invoiceNo}` : `${l.orderConfirmation} ${d.orderRef}`;
  const pct = `${d.vatBp / 100}%`;
  const rc = d.reverseCharge ? (l.reverseCharge ?? "Reverse charge") : "";
  const vatLabel = d.reverseCharge ? `${l.vat} ${pct} (${rc})` : `${l.vat} ${pct}`;
  const delivery = d.delivery === "shipping" ? (d.carrier ? `${l.shipping} (${d.carrier})` : l.shipping) : l.pickup;
  // Who pays the VAT (reverse charge) and which invoice a credit note credits.
  const notes = [
    ...(d.reverseCharge ? [rc, `${l.vatNo ?? "VAT no."} ${l.seller}: ${d.reverseCharge.sellerVatNo}`, `${l.vatNo ?? "VAT no."} ${l.buyer}: ${d.reverseCharge.buyerVatNo}`] : []),
    ...(d.credit ? [`${(l.creditFor ?? "Credits invoice {no}").replace("{no}", String(d.credit.invoiceNo ?? "—"))} · ${d.credit.returnRef}`] : []),
  ];
  const head = d.credit ? `${l.creditNoteNo ?? "Credit note no."}: ${d.credit.no} · ` : d.invoiceNo ? `${l.invoiceNo}: ${d.invoiceNo} · ` : "";
  const shipRow = d.credit && !d.shippingInclOre ? null : delivery;
  const closing = d.credit ? (l.refunded ?? "") : d.invoiceNo ? l.paid : "";
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e5e7eb"';
  const num = 'style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap"';
  const html = `<!doctype html><html><body style="margin:0;background:#f5f7fb;font-family:Arial,Helvetica,sans-serif;color:#0b1530">
<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff">
<h1 style="font-size:22px;margin:0 0 4px">${esc(title)}</h1>
<p style="margin:0 0 16px;color:#4b5563">${esc(head)}${esc(l.date)}: ${esc(d.date)} · ${esc(l.order)}: ${esc(d.orderRef)}</p>
<table role="presentation" style="width:100%;margin-bottom:16px"><tr>
<td style="vertical-align:top;width:50%"><strong>${esc(l.seller)}</strong><br>${partyLines(d.seller, l).map(esc).join("<br>")}</td>
<td style="vertical-align:top;width:50%"><strong>${esc(l.buyer)}</strong><br>${partyLines(d.buyer, l).map(esc).join("<br>")}</td>
</tr></table>
<table style="width:100%;border-collapse:collapse;font-size:14px">
<thead><tr style="background:#0b1530;color:#ffffff"><th ${td} align="left">${esc(l.item)}</th><th ${num}>${esc(l.qty)}</th><th ${num}>${esc(l.unitEx)}</th><th ${num}>${esc(l.amountEx)}</th></tr></thead>
<tbody>${t.rows.map((r) => `<tr><td ${td}>${esc(r.name)}${r.sku ? `<br><span style="color:#6b7280;font-size:12px">${esc(r.sku)}</span>` : ""}</td><td ${num}>${r.qty}</td><td ${num}>${esc(kr(r.unitExOre))}</td><td ${num}>${esc(kr(r.amountExOre))}</td></tr>`).join("")}
${shipRow ? `<tr><td ${td}>${esc(shipRow)}</td><td ${num}></td><td ${num}></td><td ${num}>${esc(kr(t.shippingExOre))}</td></tr>` : ""}</tbody>
<tfoot>
<tr><td colspan="3" ${num}>${esc(l.subtotalEx)}</td><td ${num}>${esc(kr(t.totalExOre))}</td></tr>
<tr><td colspan="3" ${num}>${esc(vatLabel)}</td><td ${num}>${esc(kr(t.vatOre))}</td></tr>
<tr><td colspan="3" ${num}><strong>${esc(l.total)}</strong></td><td ${num}><strong>${esc(kr(t.totalOre))}</strong></td></tr>
</tfoot></table>
${notes.length ? `<p style="margin-top:16px">${notes.map(esc).join("<br>")}</p>` : ""}
${closing ? `<p style="margin-top:16px;color:#15803d"><strong>${esc(closing)}</strong></p>` : ""}
</div></body></html>`;
  const text = [
    title,
    `${head}${l.date}: ${d.date}  ${l.order}: ${d.orderRef}`,
    "",
    `${l.seller}: ${partyLines(d.seller, l).join(", ")}`,
    `${l.buyer}: ${partyLines(d.buyer, l).join(", ")}`,
    "",
    ...t.rows.map((r) => `${r.qty} x ${r.name}${r.sku ? ` (${r.sku})` : ""}: ${kr(r.unitExOre)} = ${kr(r.amountExOre)}`),
    ...(shipRow ? [`${shipRow}: ${kr(t.shippingExOre)}`] : []),
    "",
    `${l.subtotalEx}: ${kr(t.totalExOre)}`,
    `${vatLabel}: ${kr(t.vatOre)}`,
    `${l.total}: ${kr(t.totalOre)}`,
    ...(notes.length ? ["", ...notes] : []),
    ...(closing ? ["", closing] : []),
  ].join("\n");
  return { html, text, title };
}
