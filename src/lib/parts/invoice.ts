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
export type Party = { name: string; company?: string | null; cvr?: string | null; street?: string | null; postcode?: string | null; city?: string | null; country?: string | null; email?: string | null; phone?: string | null };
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

export function partyLines(p: Party, l: InvoiceLabels): string[] {
  return [p.company ?? "", p.company ? p.name : p.name, p.cvr ? `${l.cvr} ${p.cvr}` : "", p.street ?? "",
    [p.postcode, p.city].filter(Boolean).join(" "), p.country ?? "", p.email ?? "", p.phone ?? ""].filter((x, i, a) => x && a.indexOf(x) === i);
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
  const html = `<!doctype html><html><body style="margin:0;background:#f5f1ee;font-family:Arial,Helvetica,sans-serif;color:#2d2a2a">
<div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff">
<h1 style="font-size:22px;margin:0 0 4px">${esc(title)}</h1>
<p style="margin:0 0 16px;color:#4b5563">${esc(head)}${esc(l.date)}: ${esc(d.date)} · ${esc(l.order)}: ${esc(d.orderRef)}</p>
<table role="presentation" style="width:100%;margin-bottom:16px"><tr>
<td style="vertical-align:top;width:50%"><strong>${esc(l.seller)}</strong><br>${partyLines(d.seller, l).map(esc).join("<br>")}</td>
<td style="vertical-align:top;width:50%"><strong>${esc(l.buyer)}</strong><br>${partyLines(d.buyer, l).map(esc).join("<br>")}</td>
</tr></table>
<table style="width:100%;border-collapse:collapse;font-size:14px">
<thead><tr style="background:#2d2a2a;color:#ffffff"><th ${td} align="left">${esc(l.item)}</th><th ${num}>${esc(l.qty)}</th><th ${num}>${esc(l.unitEx)}</th><th ${num}>${esc(l.amountEx)}</th></tr></thead>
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

// ---------------------------------------------------------------------------
// The same invoice as a PDF (attached to the invoice e-mail and downloadable
// from the order). pdf-lib draws it with the built-in Helvetica font, which
// covers Danish letters; any other character is replaced so drawing never fails.
// ---------------------------------------------------------------------------

/** Text the built-in PDF font can draw (Windows-1252 letters; others become "?"). */
export function pdfSafe(s: string, supported: Set<number>): string {
  return Array.from(s.replace(/[   ]/g, " ").replace(/[‐-‒]/g, "-"))
    .map((ch) => (supported.has(ch.codePointAt(0) as number) ? ch : "?")).join("");
}

export async function invoicePdf(d: InvoiceData, l: InvoiceLabels, locale: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(font.getCharacterSet());
  const safe = (s: string) => pdfSafe(s, supported);
  const t = invoiceTotals(d.lines, d.shippingInclOre, d.vatBp);
  const kr = (o: number) => formatKr(o, locale);
  const title = d.credit ? `${l.creditNote ?? "Credit note"} ${d.credit.no}` : d.invoiceNo ? `${l.invoice} ${d.invoiceNo}` : `${l.orderConfirmation} ${d.orderRef}`;
  doc.setTitle(safe(title));
  doc.setAuthor(safe(d.seller.name));
  const ink = rgb(0.18, 0.16, 0.16);
  const muted = rgb(0.42, 0.45, 0.5);
  const W = 595.28;
  const H = 841.89;
  const M = 48;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, size = 10, f = font, color = ink) => page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, xr: number, size = 10, f = font) => text(s, xr - f.widthOfTextAtSize(safe(s), size), size, f);
  /** Cuts a line to fit the width (long part names). */
  const fit = (s: string, width: number, size = 10) => {
    const v = safe(s);
    if (font.widthOfTextAtSize(v, size) <= width) return v;
    const dots = supported.has(0x2026) ? "\u2026" : "...";
    let n = v.length;
    while (n > 1 && font.widthOfTextAtSize(v.slice(0, n) + dots, size) > width) n -= 1;
    return v.slice(0, n) + dots;
  };
  const room = (h: number) => {
    if (y - h < M + 40) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };

  text(title, M, 20, bold);
  y -= 18;
  const head = d.credit ? `${l.creditNoteNo ?? "Credit note no."}: ${d.credit.no} · ` : d.invoiceNo ? `${l.invoiceNo}: ${d.invoiceNo} · ` : "";
  text(`${head}${l.date}: ${d.date} · ${l.order}: ${d.orderRef}`, M, 10, font, muted);
  y -= 28;
  const top = y;
  const col = (label: string, lines: string[], x: number) => {
    y = top;
    text(label, x, 11, bold);
    for (const line of lines) {
      y -= 14;
      text(fit(line, W / 2 - M - 10), x, 10);
    }
    return y;
  };
  const yl = col(l.seller, partyLines(d.seller, l), M);
  const yr = col(l.buyer, partyLines(d.buyer, l), W / 2 + 5);
  y = Math.min(yl, yr) - 28;

  // Table: item | qty | unit ex VAT | amount ex VAT.
  const xQty = W - M - 230;
  const xUnit = W - M - 100;
  const xAmt = W - M;
  page.drawRectangle({ x: M - 4, y: y - 6, width: W - 2 * M + 8, height: 20, color: ink });
  const white = rgb(1, 1, 1);
  text(l.item, M, 10, bold, white);
  page.drawText(safe(l.qty), { x: xQty - bold.widthOfTextAtSize(safe(l.qty), 10), y, size: 10, font: bold, color: white });
  page.drawText(safe(l.unitEx), { x: xUnit - bold.widthOfTextAtSize(safe(l.unitEx), 10), y, size: 10, font: bold, color: white });
  page.drawText(safe(l.amountEx), { x: xAmt - bold.widthOfTextAtSize(safe(l.amountEx), 10), y, size: 10, font: bold, color: white });
  y -= 24;
  const line = () => page.drawLine({ start: { x: M - 4, y: y - 6 }, end: { x: W - M + 4, y: y - 6 }, thickness: 0.5, color: rgb(0.9, 0.91, 0.92) });
  for (const r of t.rows) {
    room(r.sku ? 32 : 20);
    text(fit(r.name, xQty - M - 40), M);
    right(String(r.qty), xQty);
    right(kr(r.unitExOre), xUnit);
    right(kr(r.amountExOre), xAmt);
    if (r.sku) {
      y -= 12;
      text(fit(r.sku, xQty - M - 40), M, 8, font, muted);
    }
    line();
    y -= 20;
  }
  const delivery = d.delivery === "shipping" ? (d.carrier ? `${l.shipping} (${d.carrier})` : l.shipping) : l.pickup;
  if (!(d.credit && !d.shippingInclOre)) {
    room(20);
    text(fit(delivery, xQty - M - 40), M);
    right(kr(t.shippingExOre), xAmt);
    line();
    y -= 20;
  }
  const pct = `${d.vatBp / 100}%`;
  const rc = d.reverseCharge ? (l.reverseCharge ?? "Reverse charge") : "";
  const sum = (label: string, value: string, f = font) => {
    room(18);
    right(label, xUnit, 10, f);
    right(value, xAmt, 10, f);
    y -= 16;
  };
  y -= 4;
  sum(l.subtotalEx, kr(t.totalExOre));
  sum(d.reverseCharge ? `${l.vat} ${pct} (${rc})` : `${l.vat} ${pct}`, kr(t.vatOre));
  sum(l.total, kr(t.totalOre), bold);
  const notes = [
    ...(d.reverseCharge ? [rc, `${l.vatNo ?? "VAT no."} ${l.seller}: ${d.reverseCharge.sellerVatNo}`, `${l.vatNo ?? "VAT no."} ${l.buyer}: ${d.reverseCharge.buyerVatNo}`] : []),
    ...(d.credit ? [`${(l.creditFor ?? "Credits invoice {no}").replace("{no}", String(d.credit.invoiceNo ?? "-"))} · ${d.credit.returnRef}`] : []),
  ];
  if (notes.length) y -= 10;
  for (const n of notes) {
    room(14);
    text(fit(n, W - 2 * M), M);
    y -= 14;
  }
  const closing = d.credit ? (l.refunded ?? "") : d.invoiceNo ? l.paid : "";
  if (closing) {
    y -= 10;
    room(16);
    text(closing, M, 11, bold, rgb(0.08, 0.5, 0.24));
  }
  // Footer on every page: the seller.
  const foot = safe([d.seller.name, d.seller.cvr ? `${l.cvr} ${d.seller.cvr}` : "", d.seller.street, [d.seller.postcode, d.seller.city].filter(Boolean).join(" "), d.seller.phone]
    .filter(Boolean).join(" · "));
  for (const p of doc.getPages()) {
    p.drawText(foot, { x: M, y: M - 20, size: 8, font, color: muted });
  }
  return doc.save();
}
