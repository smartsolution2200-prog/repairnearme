import { test } from "node:test";
import assert from "node:assert/strict";
import { EU_COUNTRIES, cleanVatNumber, isEuCountry, postcodeOk, vatPrefix } from "../../src/lib/parts/eu.ts";
import { renderInvoice, partyLines } from "../../src/lib/parts/invoice.ts";

const labels = Object.fromEntries(["invoice", "orderConfirmation", "invoiceNo", "date", "order", "seller", "buyer", "cvr", "item", "qty", "unitEx",
  "amountEx", "shipping", "pickup", "subtotalEx", "vat", "total", "paid", "reverseCharge", "vatNo", "creditNote", "creditNoteNo", "creditFor",
  "refunded", "adjustment"].map((k) => [k, k]));
labels.creditFor = "credits {no}";
const base = {
  invoiceNo: 9, date: "17. december 2026", orderRef: "RNM-P1", delivery: "shipping",
  seller: { name: "ITSMARTSOLUTIONS", cvr: "39832860" }, buyer: { name: "Ann", company: "Test GmbH" },
  lines: [{ name: "Screen", sku: "S1", qty: 2, unitInclOre: 7920 }], shippingInclOre: 9900,
};

test("EU countries exclude Denmark; Greece uses EL", () => {
  assert.equal(isEuCountry("DK"), false);
  assert.equal(isEuCountry("DE"), true);
  assert.equal(EU_COUNTRIES.length, 26);
  assert.equal(vatPrefix("GR"), "EL");
});

test("VAT numbers are cleaned for VIES", () => {
  assert.equal(cleanVatNumber("de 123.456.789", "DE"), "123456789");
  assert.equal(cleanVatNumber("EL123456789", "GR"), "123456789");
  assert.equal(cleanVatNumber("FR 12 345678901", "FR"), "12345678901");
  assert.equal(cleanVatNumber("x", "DE"), null);
});

test("postcodes: 4 digits in Denmark, own format elsewhere", () => {
  assert.equal(postcodeOk("2200", "DK"), true);
  assert.equal(postcodeOk("220", "DK"), false);
  assert.equal(postcodeOk("10115", "DE"), true);
  assert.equal(postcodeOk("1012 AB", "NL"), true);
  assert.equal(postcodeOk("<x>", "DE"), false);
});

test("reverse-charge invoice: no VAT, both VAT numbers, carrier on shipping", () => {
  const doc = renderInvoice({ ...base, vatBp: 0, carrier: "UPS", reverseCharge: { sellerVatNo: "DK39832860", buyerVatNo: "DE123456789" } }, labels, "en");
  assert.match(doc.text, /DK39832860/);
  assert.match(doc.text, /DE123456789/);
  assert.match(doc.text, /reverseCharge/);
  assert.match(doc.text, /shipping \(UPS\)/);
  assert.match(doc.text, /vat 0% \(reverseCharge\): 0,00/);
  assert.match(doc.text, /total: 257,40/);
});

test("credit note names the invoice it credits and leaves out shipping when not refunded", () => {
  const doc = renderInvoice({ ...base, vatBp: 2500, shippingInclOre: 0, credit: { no: 3, invoiceNo: 9, returnRef: "RNM-R100001" } }, labels, "en");
  assert.match(doc.title, /creditNote 3/);
  assert.match(doc.text, /credits 9 · RNM-R100001/);
  assert.doesNotMatch(doc.text, /^shipping/m);
  assert.match(doc.text, /refunded/);
});

test("a buyer abroad gets the country under the city", () => {
  assert.deepEqual(partyLines({ name: "Anna", street: "Weg 1", postcode: "10115", city: "Berlin", country: "Tyskland" }, { cvr: "CVR" }), ["Anna", "Weg 1", "10115 Berlin", "Tyskland"]);
  assert.deepEqual(partyLines({ name: "Bo", postcode: "2200", city: "København N", country: null }, { cvr: "CVR" }), ["Bo", "2200 København N"]);
});
