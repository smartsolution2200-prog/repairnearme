// Unit tests for src/lib/support/cases.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { caseNumber, one, CASE_TOPICS, CASE_STATUSES, CASE_BADGE } from "../../src/lib/support/cases.ts";

test("caseNumber pads the id", () => {
  assert.equal(caseNumber(42), "S-000042");
  assert.equal(caseNumber(1234567), "S-1234567");
});

test("one takes a single embedded row", () => {
  assert.deepEqual(one([{ a: 1 }]), { a: 1 });
  assert.deepEqual(one({ a: 2 }), { a: 2 });
  assert.equal(one([]), null);
  assert.equal(one(null), null);
});

test("topics and statuses match the database checks", () => {
  assert.deepEqual([...CASE_TOPICS], ["booking", "quality", "price", "shop", "account", "other"]);
  assert.deepEqual([...CASE_STATUSES], ["open", "in_progress", "resolved"]);
  for (const s of CASE_STATUSES) assert.ok(CASE_BADGE[s]);
});
