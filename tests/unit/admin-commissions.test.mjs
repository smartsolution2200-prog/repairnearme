import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePercent, parseKroner, readCommission, commissionProblem, formatCommission } from "../../src/lib/admin/commissions.ts";

test("percentages become basis points", () => {
  assert.equal(parsePercent("15"), 1500);
  assert.equal(parsePercent("12,5"), 1250);
  assert.equal(parsePercent(" 7.25 % "), 725);
  assert.equal(parsePercent("100"), 10000);
  assert.equal(parsePercent("100.01"), null);
  assert.equal(parsePercent("1.234"), null);
  assert.equal(parsePercent("-1"), null);
  assert.equal(parsePercent(""), null);
});

test("kroner become øre", () => {
  assert.equal(parseKroner("150"), 15000);
  assert.equal(parseKroner("149,50"), 14950);
  assert.equal(parseKroner("1.000"), 100000);
  assert.equal(parseKroner("1.000,75 kr."), 100075);
  assert.equal(parseKroner("0"), 0);
  assert.equal(parseKroner("abc"), null);
  assert.equal(parseKroner("1,234"), null);
});

test("rules are read and checked", () => {
  const form = (o) => (k) => o[k];
  const c = readCommission(form({ kind: "fixed", value: "150", partnerId: "nope", startsOn: "2026-12-10", endsOn: "2026-12-01" }));
  assert.equal(c.partnerId, null);
  assert.equal(c.value, 15000);
  assert.equal(commissionProblem(c), "dates");
  assert.equal(commissionProblem(readCommission(form({ kind: "percent", value: "150" }))), "value");
  assert.equal(commissionProblem(readCommission(form({ kind: "percent", value: "15", startsOn: "2026-02-30" }))), "dates");
  assert.equal(commissionProblem(readCommission(form({ kind: "percent", value: "15" }))), null);
});

test("values are shown in the page language", () => {
  assert.equal(formatCommission("percent", 1250, null, "da"), "12,50 %");
  assert.equal(formatCommission("percent", 1500, null, "en"), "15 %");
  assert.equal(formatCommission("fixed", null, 14950, "da"), "149,50 kr.");
});
