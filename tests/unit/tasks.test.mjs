// Unit tests for src/lib/tasks/tasks.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePriceKr } from "../../src/lib/partners/services.ts";
import { looksLikeImage, readOfferAmount, readTask, shownTaskStatus, validateTask } from "../../src/lib/tasks/tasks.ts";

const form = (o) => ({ get: (k) => o[k] ?? null });
const good = { category: "screen-replacement", brand: "", deviceModel: "iPhone 13", description: "The screen is cracked and touch fails", budget: "800", postcode: "2200" };

test("readTask trims the fields", () => {
  assert.deepEqual(readTask(form({ ...good, deviceModel: "  iPhone 13 " })), good);
});

test("validateTask accepts a good task and reads the budget", () => {
  const r = validateTask(good, parsePriceKr(good.budget), ["screen-replacement"], ["apple"]);
  assert.deepEqual(r, { errors: {}, budgetOre: 80000 });
  assert.equal(validateTask({ ...good, budget: "" }, parsePriceKr(""), ["screen-replacement"], []).budgetOre, null);
});

test("validateTask reports each bad field", () => {
  const bad = { category: "nope", brand: "x", deviceModel: "i", description: "short", budget: "abc", postcode: "22" };
  const r = validateTask(bad, parsePriceKr(bad.budget), ["screen-replacement"], ["apple"]);
  assert.deepEqual(r.errors, { category: "invalid", brand: "invalid", deviceModel: "tooShort", description: "tooShort", budget: "invalid", postcode: "invalid" });
  assert.equal(validateTask({ ...good, budget: "0,50" }, parsePriceKr("0,50"), ["screen-replacement"], []).errors.budget, "invalid");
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
});
