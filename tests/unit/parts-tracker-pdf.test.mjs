// Unit tests for the parts order steps (src/lib/parts/steps.ts) and the
// invoice PDF (src/lib/parts/invoice.ts). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { capturesAt, nextOrderSteps, trackerIndex, trackerSteps, trackingLink, TRACKING_RE } from "../../src/lib/parts/steps.ts";
import { PDFDocument } from "pdf-lib";
import { invoicePdf, pdfSafe } from "../../src/lib/parts/invoice.ts";

test("order steps: shipping and pickup follow their own path", () => {
  assert.deepEqual(nextOrderSteps("paid", "shipping"), ["ordered", "packed", "cancelled"]);
  assert.deepEqual(nextOrderSteps("ordered", "pickup"), ["supplier_received", "cancelled"]);
  assert.deepEqual(nextOrderSteps("packed", "shipping"), ["shipped", "cancelled"]);
  assert.deepEqual(nextOrderSteps("packed", "pickup"), ["ready", "cancelled"]);
  assert.deepEqual(nextOrderSteps("shipped", "shipping"), ["completed"]);
  assert.deepEqual(nextOrderSteps("completed", "pickup"), []);
  assert.deepEqual(nextOrderSteps("cancelled", "pickup"), []);
});

test("money is taken when the parts leave the shop", () => {
  assert.equal(capturesAt("shipped", "shipping"), true);
  assert.equal(capturesAt("completed", "pickup"), true);
  assert.equal(capturesAt("ready", "pickup"), false);
  assert.equal(capturesAt("packed", "shipping"), false);
  assert.equal(capturesAt("completed", "shipping"), false);
});

test("tracker timeline position", () => {
  assert.equal(trackerSteps("shipping")[5], "shipped");
  assert.equal(trackerSteps("pickup")[5], "ready");
  assert.equal(trackerIndex("awaiting_payment", "pickup"), 0);
  assert.equal(trackerIndex("packed", "shipping"), 4);
  assert.equal(trackerIndex("completed", "shipping"), 6);
  assert.equal(trackerIndex("cancelled", "shipping"), -1);
});

test("tracking numbers and links", () => {
  assert.ok(TRACKING_RE.test("00370712345678901234"));
  assert.ok(TRACKING_RE.test("1Z 999 AA1 01 2345 6784"));
  assert.ok(!TRACKING_RE.test("ab"));
  assert.ok(!TRACKING_RE.test("<script>"));
  assert.equal(trackingLink("https://www.ups.com/track?tracknum={tracking}", "1Z 999 AA1"), "https://www.ups.com/track?tracknum=1Z999AA1");
  assert.equal(trackingLink(null, "1Z"), null);
  assert.equal(trackingLink("https://x/{tracking}", null), null);
});

test("PDF text keeps Danish letters and replaces what the font cannot draw", () => {
  const set = new Set([..."abcæøåÆØÅ ?-·"].map((c) => c.codePointAt(0)));
  assert.equal(pdfSafe("æøå ÆØÅ", set), "æøå ÆØÅ");
  assert.equal(pdfSafe("a b c", set), "a b c");
  assert.equal(pdfSafe("a→b", set), "a?b");
});

const labels = Object.fromEntries(["invoice", "orderConfirmation", "invoiceNo", "date", "order", "seller", "buyer", "cvr", "item", "qty", "unitEx",
  "amountEx", "shipping", "pickup", "subtotalEx", "vat", "total", "paid", "reverseCharge", "vatNo"].map((k) => [k, k]));

test("invoice PDF is a real PDF with many lines and odd characters", async () => {
  const lines = Array.from({ length: 40 }, (_, i) => ({ name: `Skærm til iPhone ${i} – OLED → «test» ${"x".repeat(i * 3)}`, sku: `SKU-${i}`, qty: 1 + (i % 3), unitInclOre: 12500 + i }));
  const pdf = await invoicePdf({
    invoiceNo: 1001, date: "17. december 2026", orderRef: "RNM-P100008", delivery: "shipping", carrier: "PostNord",
    seller: { name: "ITSMARTSOLUTIONS", cvr: "39832860", street: "Thorsgade 2 kl.", postcode: "2200", city: "København N", phone: "+45 12 34 56 78" },
    buyer: { name: "Åse Ørsted", company: "Fix ApS", cvr: "12345678", street: "Gade 1", postcode: "2100", city: "København Ø", email: "a@b.dk" },
    lines, shippingInclOre: 8000, vatBp: 2500,
  }, labels, "da");
  assert.ok(pdf instanceof Uint8Array);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString("latin1"), "%PDF-");
  assert.ok(pdf.length > 3000);
  // 40 lines do not fit one page.
  assert.ok((await PDFDocument.load(pdf)).getPageCount() >= 2);
});

test("reverse-charge invoice PDF", async () => {
  const pdf = await invoicePdf({
    invoiceNo: 1002, date: "17 December 2026", orderRef: "RNM-P100009", delivery: "shipping", carrier: "UPS",
    seller: { name: "ITSMARTSOLUTIONS", cvr: "39832860" }, buyer: { name: "Hans", company: "Reparatur GmbH" },
    lines: [{ name: "Battery", sku: null, qty: 2, unitInclOre: 10000 }], shippingInclOre: 12000, vatBp: 0,
    reverseCharge: { sellerVatNo: "DK39832860", buyerVatNo: "DE123456789" },
  }, labels, "en");
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString("latin1"), "%PDF-");
});
