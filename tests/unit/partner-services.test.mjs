// Unit tests for src/lib/partners/services.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parsePriceKr, oreToInput, formatKr, readServices, readBrands, matchesOffer, startingPrice,
} from "../../src/lib/partners/services.ts";

test("parsePriceKr reads Danish and plain prices", () => {
  assert.deepEqual(parsePriceKr("499"), { ok: true, ore: 49900 });
  assert.deepEqual(parsePriceKr("499,50"), { ok: true, ore: 49950 });
  assert.deepEqual(parsePriceKr("499.5"), { ok: true, ore: 49950 });
  assert.deepEqual(parsePriceKr("1.299"), { ok: true, ore: 129900 });
  assert.deepEqual(parsePriceKr("1.299,95 kr."), { ok: true, ore: 129995 });
  assert.deepEqual(parsePriceKr("1 299 DKK"), { ok: true, ore: 129900 });
  assert.deepEqual(parsePriceKr(""), { ok: true, ore: null });
  assert.deepEqual(parsePriceKr("-5"), { ok: false });
  assert.deepEqual(parsePriceKr("abc"), { ok: false });
  assert.deepEqual(parsePriceKr("4,999"), { ok: false });
  assert.deepEqual(parsePriceKr("100001"), { ok: false });
});

test("oreToInput shows kroner in the locale's style", () => {
  assert.equal(oreToInput(49900, "da"), "499");
  assert.equal(oreToInput(49950, "da"), "499,50");
  assert.equal(oreToInput(49950, "en"), "499.50");
  assert.equal(oreToInput(null, "da"), "");
});

test("readServices: prices only count for offered services", () => {
  const data = { "offer-screen": "on", "price-screen": "499", "price-battery": "nonsense", "offer-camera": "on", "price-camera": "x" };
  const { rows, errors } = readServices((k) => data[k], ["screen", "battery", "camera"]);
  assert.deepEqual(rows, [
    { slug: "screen", offered: true, priceOre: 49900 },
    { slug: "battery", offered: false, priceOre: null },
    { slug: "camera", offered: true, priceOre: null },
  ]);
  assert.deepEqual(errors, { camera: "priceInvalid" });
});

test("readBrands keeps only known brands", () => {
  const data = { "brand-apple": "on", "brand-evil": "on" };
  assert.deepEqual(readBrands((k) => data[k], ["apple", "samsung"]), ["apple"]);
});

test("matchesOffer and startingPrice", () => {
  const offer = { categories: ["screen", "battery"], brands: ["apple"], prices: { screen: 49900, battery: 39900 } };
  assert.equal(matchesOffer(offer, null, null), true);
  assert.equal(matchesOffer(undefined, null, null), true);
  assert.equal(matchesOffer(undefined, "screen", null), false);
  assert.equal(matchesOffer(offer, "screen", "apple"), true);
  assert.equal(matchesOffer(offer, "camera", null), false);
  assert.equal(matchesOffer(offer, null, "samsung"), false);
  assert.equal(startingPrice(offer, "screen"), 49900);
  assert.equal(startingPrice(offer, null), 39900);
  assert.equal(startingPrice(offer, "camera"), null);
  assert.equal(startingPrice({ categories: [], brands: [], prices: {} }, null), null);
});

test("formatKr never rounds a starting price", () => {
  const norm = (x) => x.replace(/\s/g, " ");
  assert.equal(norm(formatKr(49900, "da")), "499 kr.");
  assert.equal(norm(formatKr(129950, "da")), "1.299,50 kr.");
  assert.match(norm(formatKr(129950, "en")), /299,50/);
});
