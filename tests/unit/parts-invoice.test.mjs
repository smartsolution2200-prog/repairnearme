import { test } from "node:test";
import assert from "node:assert/strict";
import { exVat, invoiceTotals, renderInvoice } from "../../src/lib/parts/invoice.ts";

const labels = Object.fromEntries(["invoice", "orderConfirmation", "invoiceNo", "date", "order", "seller", "buyer", "cvr", "item", "qty", "unitEx",
  "amountEx", "shipping", "pickup", "subtotalEx", "vat", "total", "paid"].map((k) => [k, k]));

test("ex-VAT amounts and VAT add up to the total incl. VAT", () => {
  assert.equal(exVat(12500, 2500), 10000);
  const t = invoiceTotals([{ name: "Screen", sku: "S1", qty: 2, unitInclOre: 49900 }, { name: "Battery", sku: null, qty: 1, unitInclOre: 19900 }], 4900, 2500);
  assert.equal(t.totalOre, 2 * 49900 + 19900 + 4900);
  assert.equal(t.totalExOre + t.vatOre, t.totalOre);
  assert.equal(t.subtotalExOre + t.shippingExOre, t.totalExOre);
  assert.equal(t.rows[0].unitExOre, 39920);
  assert.equal(t.vatOre, t.totalOre - Math.round(t.totalOre / 1.25));
});

test("invoice shows seller and buyer CVR and escapes text", () => {
  const doc = renderInvoice({
    invoiceNo: 7, date: "16. december 2026", orderRef: "RP-1", delivery: "pickup",
    seller: { name: "ITSMARTSOLUTIONS", cvr: "39832860", street: "Thorsgade 2 kl.", postcode: "2200", city: "København N" },
    buyer: { name: "Ann", company: "Fix <Shop>", cvr: "12345678", email: "a@b.dk", phone: "12345678" },
    lines: [{ name: "Screen & glass", sku: "S1", qty: 1, unitInclOre: 12500 }], shippingInclOre: 0, vatBp: 2500,
  }, labels, "da");
  assert.match(doc.title, /invoice 7/);
  assert.match(doc.html, /39832860/);
  assert.match(doc.html, /Fix &lt;Shop&gt;/);
  assert.match(doc.html, /Screen &amp; glass/);
  assert.doesNotMatch(doc.html, /<Shop>/);
  assert.match(doc.text, /cvr 12345678/);
});

test("without an invoice number it is an order confirmation", () => {
  const doc = renderInvoice({
    invoiceNo: null, date: "x", orderRef: "RP-2", delivery: "shipping", seller: { name: "S" }, buyer: { name: "B" },
    lines: [{ name: "Part", sku: null, qty: 1, unitInclOre: 10000 }], shippingInclOre: 5000, vatBp: 2500,
  }, labels, "en");
  assert.match(doc.title, /orderConfirmation RP-2/);
  assert.doesNotMatch(doc.text, /paid/);
});
