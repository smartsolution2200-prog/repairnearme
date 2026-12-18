// Unit tests for manual part prices (src/lib/parts/price.ts). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { belowCost, oreToField, parseKr } from "../../src/lib/parts/price.ts";

test("price field: Danish and English ways of writing", () => {
  for (const [typed, ore] of [["59", 5900], ["59,50", 5950], ["59.5", 5950], ["1.299", 129900], ["1.299,50", 129950], [" 1299 kr. ", 129900], ["12.345.678", "bad"]]) {
    assert.equal(parseKr(typed), ore, typed);
  }
});

test("price field: blank means automatic, unclear input is refused", () => {
  assert.equal(parseKr(""), null);
  assert.equal(parseKr("  "), null);
  assert.equal(parseKr(null), null);
  for (const v of ["abc", "-5", "0", "0,50", "1,299.50", "12,345", "1e5", "200000"]) assert.equal(parseKr(v), "bad", v);
});

test("price field: shown the way it is typed, and read back the same", () => {
  assert.equal(oreToField(null), "");
  assert.equal(oreToField(5900), "59");
  assert.equal(oreToField(5950), "59,50");
  for (const ore of [100, 5950, 129900, 129905]) assert.equal(parseKr(oreToField(ore)), ore);
});

test("below cost: private incl. VAT, trade ex VAT", () => {
  const cost = 10000; // incl. VAT = 8000 ex
  assert.equal(belowCost({ price_ore: 9999, trade_price_ex_ore: null, cost_ore: cost }, 2500), true);
  assert.equal(belowCost({ price_ore: 10000, trade_price_ex_ore: 8000, cost_ore: cost }, 2500), false);
  assert.equal(belowCost({ price_ore: null, trade_price_ex_ore: 7999, cost_ore: cost }, 2500), true);
  assert.equal(belowCost({ price_ore: null, trade_price_ex_ore: null, cost_ore: cost }, 2500), false);
  assert.equal(belowCost({ price_ore: 100, trade_price_ex_ore: null, cost_ore: null }, 2500), false);
});
