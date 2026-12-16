/**
 * Parts invoice: amounts and the e-mail/print version. Pure functions (no Next
 * or Supabase imports) so they can be unit tested. Shop prices are stored
 * incl. VAT; the ex-VAT amounts and the VAT are worked out from the VAT rate
 * in the shop settings (vat_bp, 2500 = 25 %).
 */

/** Kroner, always with two decimals on an invoice. */
const formatKr = (ore: number, locale: string) =>
  new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", { style: "currency", currency: "DKK", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ore / 100);

export type InvoiceLine = { name: string; sku: string | null; qty: number; unitInclOre: number };
export type Party = { name: string; company?: string | null; cvr?: string | null; street?: string | null; postcode?: string | null; city?: string | null; email?: string | null; phone?: string | null };
export type InvoiceData = {
  invoiceNo: number | null; date: string; orderRef: string; delivery: "pickup" | "shipping";
  seller: Party; buyer: Party; lines: InvoiceLine[]; shippingInclOre: number; vatBp: number;
};
export type InvoiceLabels = {
  invoice: string; orderConfirmation: string; invoiceNo: string; date: string; order: string; seller: string; buyer: string;
  cvr: string; item: string; qty: string; unitEx: string; amountEx: string; shipping: string; pickup: string;
  subtotalEx: string; vat: string; total: string; paid: string;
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
  const title = d.invoiceNo ? `${l.invoice} ${d.invoiceNo}` : `${l.orderConfirmation} ${d.orderRef}`;
  const pct = `${d.vatBp / 100}%`;
  const delivery = d.delivery === "shipping" ? l.shipping : l.pickup;
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e5e7eb"';
  const num = 'style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap"';
  const html = `<!doctype html><html><body style="margin:0;background:#f5f7fb;font-family:Arial,Helvetica,sans-serif;color:#0b1530">
<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff">
<h1 style="font-size:22px;margin:0 0 4px">${esc(title)}</h1>
<p style="margin:0 0 16px;color:#4b5563">${d.invoiceNo ? `${esc(l.invoiceNo)}: ${esc(d.invoiceNo)} · ` : ""}${esc(l.date)}: ${esc(d.date)} · ${esc(l.order)}: ${esc(d.orderRef)}</p>
<table role="presentation" style="width:100%;margin-bottom:16px"><tr>
<td style="vertical-align:top;width:50%"><strong>${esc(l.seller)}</strong><br>${partyLines(d.seller, l).map(esc).join("<br>")}</td>
<td style="vertical-align:top;width:50%"><strong>${esc(l.buyer)}</strong><br>${partyLines(d.buyer, l).map(esc).join("<br>")}</td>
</tr></table>
<table style="width:100%;border-collapse:collapse;font-size:14px">
<thead><tr style="background:#0b1530;color:#ffffff"><th ${td} align="left">${esc(l.item)}</th><th ${num}>${esc(l.qty)}</th><th ${num}>${esc(l.unitEx)}</th><th ${num}>${esc(l.amountEx)}</th></tr></thead>
<tbody>${t.rows.map((r) => `<tr><td ${td}>${esc(r.name)}${r.sku ? `<br><span style="color:#6b7280;font-size:12px">${esc(r.sku)}</span>` : ""}</td><td ${num}>${r.qty}</td><td ${num}>${esc(kr(r.unitExOre))}</td><td ${num}>${esc(kr(r.amountExOre))}</td></tr>`).join("")}
<tr><td ${td}>${esc(delivery)}</td><td ${num}></td><td ${num}></td><td ${num}>${esc(kr(t.shippingExOre))}</td></tr></tbody>
<tfoot>
<tr><td colspan="3" ${num}>${esc(l.subtotalEx)}</td><td ${num}>${esc(kr(t.totalExOre))}</td></tr>
<tr><td colspan="3" ${num}>${esc(l.vat)} ${esc(pct)}</td><td ${num}>${esc(kr(t.vatOre))}</td></tr>
<tr><td colspan="3" ${num}><strong>${esc(l.total)}</strong></td><td ${num}><strong>${esc(kr(t.totalOre))}</strong></td></tr>
</tfoot></table>
${d.invoiceNo ? `<p style="margin-top:16px;color:#15803d"><strong>${esc(l.paid)}</strong></p>` : ""}
</div></body></html>`;
  const text = [
    title,
    `${l.date}: ${d.date}  ${l.order}: ${d.orderRef}`,
    "",
    `${l.seller}: ${partyLines(d.seller, l).join(", ")}`,
    `${l.buyer}: ${partyLines(d.buyer, l).join(", ")}`,
    "",
    ...t.rows.map((r) => `${r.qty} x ${r.name}${r.sku ? ` (${r.sku})` : ""}: ${kr(r.unitExOre)} = ${kr(r.amountExOre)}`),
    `${delivery}: ${kr(t.shippingExOre)}`,
    "",
    `${l.subtotalEx}: ${kr(t.totalExOre)}`,
    `${l.vat} ${pct}: ${kr(t.vatOre)}`,
    `${l.total}: ${kr(t.totalOre)}`,
    ...(d.invoiceNo ? ["", l.paid] : []),
  ].join("\n");
  return { html, text, title };
}
