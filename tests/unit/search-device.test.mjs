// Unit tests for src/lib/search/device.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeviceQuery, findModel, summariseModelPrices } from "../../src/lib/search/device.ts";

const models = [
  { id: "1", slug: "iphone-11", name: "iPhone 11", brand: "apple" },
  { id: "2", slug: "iphone-11-pro", name: "iPhone 11 Pro", brand: "apple" },
  { id: "3", slug: "galaxy-s24", name: "Galaxy S24", brand: "samsung" },
  { id: "4", slug: "galaxy-s24-plus", name: "Galaxy S24+", brand: "samsung" },
  { id: "5", slug: "google-pixel-9", name: "Google Pixel 9", brand: "google" },
];
const cats = ["screen-replacement", "battery-replacement", "back-glass"];
const kw = { "screen-replacement": ["skærm", "screen"], "battery-replacement": ["batteri", "battery"], "back-glass": ["back glass", "bagglas"] };

test("finds model and repair, nothing left for the place", () => {
  const r = parseDeviceQuery("iPhone 11 screen replacement", models, cats, kw);
  assert.equal(r.model?.slug, "iphone-11");
  assert.equal(r.category, "screen-replacement");
  assert.equal(r.place, null);
});

test("longest whole-word match wins", () => {
  assert.equal(parseDeviceQuery("iphone 11 pro skærm", models, cats, kw).model?.slug, "iphone-11-pro");
  assert.equal(parseDeviceQuery("Samsung S24+ batteri", models, cats, kw).model?.slug, "galaxy-s24-plus");
  assert.equal(parseDeviceQuery("galaxy s24 plus", models, cats, kw).model?.slug, "galaxy-s24-plus");
  assert.equal(parseDeviceQuery("pixel 9 back glass", models, cats, kw).category, "back-glass");
  assert.equal(parseDeviceQuery("iphone 110", models, cats, kw).model, null);
});

test("keeps the postcode or street as the place", () => {
  const r = parseDeviceQuery("samsung s24 batteri 2200", models, cats, kw);
  assert.equal(r.model?.slug, "galaxy-s24");
  assert.equal(r.place, "2200");
  assert.equal(parseDeviceQuery("iPhone 11 skærm Nørrebrogade 10", models, cats, kw).place, "nørrebrogade 10");
});

test("plain addresses are left as typed", () => {
  const r = parseDeviceQuery("Thorsgade 2, 2200 København N", models, cats, kw);
  assert.deepEqual(r, { model: null, category: null, place: "Thorsgade 2, 2200 København N" });
});

test("findModel accepts the list value or a typed name", () => {
  assert.equal(findModel("iPhone 11 Pro", models)?.id, "2");
  assert.equal(findModel("galaxy-s24", models)?.id, "3");
  assert.equal(findModel("s24", models)?.id, "3");
  assert.equal(findModel("", models), null);
});

test("summariseModelPrices gives the lowest price per repair", () => {
  const s = summariseModelPrices([
    { category: "screen-replacement", variant: "Original", priceOre: 129900 },
    { category: "screen-replacement", variant: "Incell", priceOre: 49900 },
    { category: "battery-replacement", variant: "", priceOre: 49900 },
  ]);
  assert.equal(s[0].category, "screen-replacement");
  assert.equal(s[0].fromOre, 49900);
  assert.deepEqual(s[0].variants.map((v) => v.variant), ["Incell", "Original"]);
  assert.equal(s[1].fromOre, 49900);
});
