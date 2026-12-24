// Unit tests for the repair tracker helpers in src/lib/jobs/status.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceHolder, readLateRules, isLate } from "../../src/lib/jobs/status.ts";

test("deviceHolder follows the service type", () => {
  assert.equal(deviceHolder("requested", "dropoff"), "customer");
  assert.equal(deviceHolder("in_repair", "dropoff"), "shop");
  assert.equal(deviceHolder("in_repair", "home_visit"), "technician");
  assert.equal(deviceHolder("out_for_delivery", "pickup"), "courier");
  assert.equal(deviceHolder("completed", "pickup"), "customer");
  assert.equal(deviceHolder("cancelled", "dropoff"), null);
});

test("readLateRules ignores missing or bad values", () => {
  assert.deepEqual(readLateRules({}), { replyHours: null, stepHours: null });
  assert.deepEqual(readLateRules({ job_reply_hours: "4", job_step_hours: "72" }), { replyHours: 4, stepHours: 72 });
  assert.deepEqual(readLateRules({ job_reply_hours: "0", job_step_hours: "abc" }), { replyHours: null, stepHours: null });
});

test("isLate uses the right limit and skips customer waits", () => {
  const rules = { replyHours: 4, stepHours: 48 };
  const now = Date.parse("2026-12-24T12:00:00Z");
  assert.equal(isLate("requested", "2026-12-24T07:00:00Z", rules, now), true);
  assert.equal(isLate("requested", "2026-12-24T09:00:00Z", rules, now), false);
  assert.equal(isLate("in_repair", "2026-12-23T12:00:00Z", rules, now), false);
  assert.equal(isLate("in_repair", "2026-12-21T12:00:00Z", rules, now), true);
  assert.equal(isLate("in_repair", "2026-12-21T12:00:00Z", rules, now, true), false);
  assert.equal(isLate("ready_for_collection", "2026-12-01T12:00:00Z", rules, now), false);
  assert.equal(isLate("completed", "2026-12-01T12:00:00Z", rules, now), false);
  assert.equal(isLate("requested", "2026-12-01T12:00:00Z", { replyHours: null, stepHours: 1 }, now), false);
});
