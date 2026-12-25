// Unit tests for src/lib/tasks/tasks.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePriceKr } from "../../src/lib/partners/services.ts";
import { DETAIL_FIELDS, FORM_KINDS, looksLikeImage, looksLikeTaskMedia, mediaProblem, readOfferAmount, readTask, shownTaskStatus, validateTask } from "../../src/lib/tasks/tasks.ts";

const form = (o) => ({ get: (k) => (Array.isArray(o[k]) ? o[k][0] : o[k]) ?? null, getAll: (k) => [o[k] ?? []].flat() });
const base = { description: "The screen is cracked and touch fails", budgetType: "fixed", budget: "800", postcode: "2200", city: "København N", serviceTypes: ["dropoff"] };
const today = "2026-12-25";
const check = (o, kind, cats = [o.category], brands = ["apple"]) => {
  const v = readTask(form(o), kind);
  return validateTask(v, kind, parsePriceKr(v.budget), parsePriceKr(v.budgetMax), cats, brands, today);
};
const phone = { ...base, category: "screen-replacement", brand: "apple", title: "  iPhone 13 ", "d-damage": "drop" };

test("each kind of category reads its own answers", () => {
  const car = readTask(form({ ...base, category: "car-brakes", brand: "apple", "d-make": "VW", "d-model": "Golf", "d-year": "2017", "d-floor": "3" }), "vehicle");
  assert.equal(car.title, "VW Golf 2017");
  assert.equal(car.brand, "");
  assert.deepEqual(car.details, { make: "VW", model: "Golf", year: "2017" });
  assert.equal(readTask(form(phone), "device").title, "iPhone 13");
  assert.equal(readTask(form({ ...base, "d-brand": "Bosch", "d-applianceType": "built-in" }), "appliance").title, "Bosch built-in");
  assert.equal(readTask(form({ ...base, "d-itemType": "armchair" }), "item").title, "armchair");
  assert.deepEqual(readTask(form({ ...base, serviceTypes: ["teleport", "pickup"] }), "item").serviceTypes, ["pickup"]);
});

test("a good request passes for every kind of category", () => {
  const good = {
    device: phone,
    vehicle: { ...base, category: "c", "d-make": "VW", "d-model": "Golf", "d-year": "2017", "d-fuel": "diesel", "d-mileage": "120.000" },
    appliance: { ...base, category: "c", "d-brand": "Bosch" },
    property: { ...base, category: "c", title: "Kitchen tap drips", "d-propertyType": "apartment" },
    item: { ...base, category: "c", "d-itemType": "armchair" },
  };
  assert.deepEqual(Object.keys(good), [...FORM_KINDS]);
  for (const kind of FORM_KINDS) assert.deepEqual(check(good[kind], kind), { errors: {}, budgetOre: 80000, budgetMaxOre: null }, kind);
});

test("budget: open, fixed or a range that goes up", () => {
  assert.deepEqual(check({ ...phone, budgetType: "open", budget: "abc" }, "device"), { errors: {}, budgetOre: null, budgetMaxOre: null });
  assert.deepEqual(check({ ...phone, budgetType: "range", budgetMax: "1.200" }, "device"), { errors: {}, budgetOre: 80000, budgetMaxOre: 120000 });
  assert.deepEqual(check({ ...phone, budgetType: "range", budgetMax: "700" }, "device").errors, { budgetMax: "invalid" });
  assert.deepEqual(check({ ...phone, budget: "0,50" }, "device").errors, { budget: "invalid" });
});

test("validateTask reports each bad field", () => {
  const r = check({ category: "nope", brand: "x", title: "i", description: "short", budgetType: "fixed", budget: "abc", postcode: "22", preferredDate: "2026-12-24", "d-damage": "aliens" }, "device", ["screen-replacement"]);
  assert.deepEqual(r.errors, { category: "invalid", brand: "invalid", "details.damage": "invalid", title: "tooShort", description: "tooShort", postcode: "invalid", city: "required", preferredDate: "invalid", serviceTypes: "required", budget: "invalid" });
  assert.deepEqual(check({ ...base, category: "c", "d-make": "VW", "d-model": "Golf", "d-year": "3017" }, "vehicle").errors, { "details.year": "invalid" });
  assert.deepEqual(check({ ...base, category: "c" }, "appliance").errors, { "details.brand": "required" });
});

test("mediaProblem limits the number, type and size of files", () => {
  const f = (type, mb = 1) => ({ type, size: mb * 1024 * 1024 });
  assert.equal(mediaProblem([]), null);
  assert.equal(mediaProblem([...Array(15).fill(f("image/jpeg", 0.5)), f("video/mp4", 10), f("video/quicktime", 10)]), null);
  assert.equal(mediaProblem(Array(16).fill(f("image/jpeg"))), "photos");
  assert.equal(mediaProblem(Array(3).fill(f("video/mp4"))), "videos");
  assert.equal(mediaProblem([f("video/mp4", 21)]), "tooLarge");
  assert.equal(mediaProblem([f("video/mp4", 18), f("video/mp4", 18)]), "tooLarge");
  assert.equal(mediaProblem([f("application/pdf")]), "fileType");
});

test("every question and answer has a label in Danish and English", () => {
  for (const l of ["da", "en"]) {
    const m = JSON.parse(readFileSync(new URL(`../../messages/${l}.json`, import.meta.url))).Tasks;
    for (const f of Object.values(DETAIL_FIELDS).flat()) {
      assert.ok(m.details[f.key], `${l} details.${f.key}`);
      for (const o of f.options ?? []) assert.ok(m.options[f.key][o], `${l} options.${f.key}.${o}`);
    }
    for (const k of FORM_KINDS) assert.ok(m.form.about[k], `${l} about.${k}`);
  }
});

test("readOfferAmount: accept takes the budget, otherwise the typed price", () => {
  assert.equal(readOfferAmount("accept", parsePriceKr(""), 80000), 80000);
  assert.equal(readOfferAmount("accept", parsePriceKr("500"), null), null);
  assert.equal(readOfferAmount("price", parsePriceKr("1.299"), 80000), 129900);
  assert.equal(readOfferAmount("price", parsePriceKr(""), 80000), null);
  assert.equal(readOfferAmount("price", parsePriceKr("0"), 80000), null);
});

test("shownTaskStatus marks open tasks past their end as expired", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  assert.equal(shownTaskStatus("open", "2026-12-19T12:00:00Z", now), "expired");
  assert.equal(shownTaskStatus("open", "2026-12-21T12:00:00Z", now), "open");
  assert.equal(shownTaskStatus("assigned", "2026-12-19T12:00:00Z", now), "assigned");
});

test("looksLikeImage checks the first bytes", () => {
  assert.equal(looksLikeImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"), true);
  assert.equal(looksLikeImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "image/jpeg"), false);
  assert.equal(looksLikeImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "image/png"), true);
  assert.equal(looksLikeImage(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), "video/mp4"), false);
  assert.equal(looksLikeTaskMedia(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), "video/quicktime"), true);
});
