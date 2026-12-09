import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMonth, monthRange, currentMonth, summarize, statementsByMonth, toCsv, oreToCsv } from "../../src/lib/commission-statement.ts";

const e = (completed_on, base_ore, commission_ore, invoiced_at = null, paid_at = null) =>
  ({ completed_on, base_ore, commission_ore, invoiced_at, paid_at });

test("months are read and turned into date ranges", () => {
  assert.equal(parseMonth("2026-12"), "2026-12");
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(parseMonth("2026-1"), null);
  assert.equal(parseMonth(["2026-12"]), null);
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2027-01-01" });
  assert.deepEqual(monthRange("2026-02"), { from: "2026-02-01", to: "2026-03-01" });
  assert.equal(currentMonth(new Date("2026-12-31T23:30:00Z")), "2027-01"); // Copenhagen is an hour ahead
});

test("a month's totals and state", () => {
  const s = summarize("2026-12", [e("2026-12-01", 129900, 12990, "x"), e("2026-12-02", null, null, "x")]);
  assert.deepEqual(s, { month: "2026-12", jobs: 2, baseOre: 129900, commissionOre: 12990, missingPrice: 1, state: "invoiced" });
  assert.equal(summarize("2026-12", [e("2026-12-01", 1, 1, "x", "y")]).state, "paid");
  assert.equal(summarize("2026-12", [e("2026-12-01", 1, 1, "x", "y"), e("2026-12-03", 1, 1)]).state, "open");
  assert.equal(summarize("2026-12", []).state, "open");
});

test("statements are grouped by month, newest first", () => {
  const list = statementsByMonth([e("2026-11-30", 100, 10), e("2026-12-01", 200, 20), e("2026-12-09", 300, 30)]);
  assert.deepEqual(list.map((s) => [s.month, s.jobs, s.commissionOre]), [["2026-12", 2, 50], ["2026-11", 1, 10]]);
});

test("CSV is safe for Excel", () => {
  const csv = toCsv([["Shop", "Amount"], ["Hansen; Co \"A\"", oreToCsv(12990)], ["=HYPERLINK(1)", "-5"], [null, oreToCsv(null)]]);
  assert.ok(csv.startsWith("﻿"));
  assert.equal(csv.slice(1), 'Shop;Amount\r\n"Hansen; Co ""A""";129,90\r\n\'=HYPERLINK(1);-5\r\n;\r\n');
});
