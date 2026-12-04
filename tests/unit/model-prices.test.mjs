// Unit tests for src/lib/partners/model-prices.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseModelPriceLines, formatModelPriceLines } from "../../src/lib/partners/model-prices.ts";
import { findModel, normalise } from "../../src/lib/search/device.ts";
import { parsePriceKr } from "../../src/lib/partners/services.ts";
const H = { findModel, normalise, parsePriceKr };

const models = [
  { id: "m1", slug: "iphone-11", name: "iPhone 11", brand: "apple" },
  { id: "m2", slug: "iphone-11-pro", name: "iPhone 11 Pro", brand: "apple" },
  { id: "m3", slug: "galaxy-s24-plus", name: "Galaxy S24+", brand: "samsung" },
];
const cats = [
  { id: "c1", slug: "screen-replacement", name: "Skærmudskiftning" },
  { id: "c2", slug: "battery-replacement", name: "Batteriudskiftning" },
];
const kw = { "screen-replacement": ["skærm", "screen"], "battery-replacement": ["batteri", "battery"] };

test("reads lines with and without a variant", () => {
  const r = parseModelPriceLines(
    "iPhone 11; Skærmudskiftning; OLED / Premium; 699\niPhone 11 Pro\tbattery\t499,50\nSamsung S24+ | skærm | Original | 1.800 kr\n# comment\n",
    models, cats, kw, H,
  );
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows, [
    { modelId: "m1", categoryId: "c1", variant: "OLED / Premium", priceOre: 69900 },
    { modelId: "m2", categoryId: "c2", variant: "", priceOre: 49950 },
    { modelId: "m3", categoryId: "c1", variant: "Original", priceOre: 180000 },
  ]);
});

test("reports each bad line with its number and reason", () => {
  const r = parseModelPriceLines("iPhone 99; Skærm; 699\niPhone 11; Kaffe; 10\niPhone 11; Skærm; gratis\njust text", models, cats, kw, H);
  assert.deepEqual(r.errors.map((e) => [e.line, e.reason]), [[1, "model"], [2, "repair"], [3, "price"], [4, "format"]]);
  assert.equal(r.rows.length, 0);
});

test("format and parse round-trip", () => {
  const text = formatModelPriceLines([
    { modelName: "iPhone 11", categoryName: "Skærmudskiftning", variant: "Incell", priceOre: 49900 },
    { modelName: "Galaxy S24+", categoryName: "Batteriudskiftning", variant: "", priceOre: 69950 },
  ]);
  assert.equal(text, "iPhone 11; Skærmudskiftning; Incell; 499\nGalaxy S24+; Batteriudskiftning; 699,50");
  const r = parseModelPriceLines(text, models, cats, kw, H);
  assert.equal(r.errors.length, 0);
  assert.equal(r.rows[1].priceOre, 69950);
});
