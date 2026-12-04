// Unit tests for src/lib/jobs/status.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nextStatuses, trackerSteps, canCustomerCancel, isOpen, readBooking, validateBooking, copenhagenToDate,
  repairGate, partnerNext, canSendQuote, latestQuote, openAt,
} from "../../src/lib/jobs/status.ts";

test("nextStatuses follows the service type", () => {
  assert.deepEqual(nextStatuses("requested", "dropoff"), ["accepted", "rejected"]);
  assert.deepEqual(nextStatuses("accepted", "home_visit"), ["technician_on_the_way"]);
  assert.deepEqual(nextStatuses("accepted", "pickup"), ["device_received"]);
  assert.deepEqual(nextStatuses("repair_completed", "dropoff"), ["ready_for_collection"]);
  assert.deepEqual(nextStatuses("repair_completed", "pickup"), ["out_for_delivery"]);
  assert.deepEqual(nextStatuses("repair_completed", "home_visit"), ["completed"]);
  assert.deepEqual(nextStatuses("completed", "dropoff"), []);
  assert.deepEqual(nextStatuses("rejected", "dropoff"), []);
});

test("every tracker step can be reached by the allowed next steps", () => {
  for (const type of ["dropoff", "pickup", "home_visit"]) {
    const steps = trackerSteps(type);
    assert.equal(steps[0], "requested");
    assert.equal(steps.at(-1), "completed");
    for (let i = 0; i < steps.length - 1; i++) {
      assert.ok(nextStatuses(steps[i], type).includes(steps[i + 1]), `${type}: ${steps[i]} -> ${steps[i + 1]}`);
    }
  }
  assert.ok(!trackerSteps("dropoff").includes("out_for_delivery"), "drop-off has no delivery step");
});

test("cancel and open rules", () => {
  assert.equal(canCustomerCancel("requested"), true);
  assert.equal(canCustomerCancel("accepted"), true);
  assert.equal(canCustomerCancel("device_received"), false);
  assert.equal(isOpen("in_repair"), true);
  assert.equal(isOpen("rejected"), false);
});

const offered = { categories: ["screen-replacement"], brands: ["apple"], serviceTypes: ["dropoff", "pickup"] };
const now = new Date("2026-12-04T12:00:00Z");
const base = {
  category: "screen-replacement", brand: "", deviceModel: "", problem: "Cracked screen, touch dead",
  serviceType: "dropoff", preferredTime: "", contactName: "Kim", contactPhone: "+45 12 34 56 78",
  street: "", postcode: "", city: "",
};

test("validateBooking accepts a simple drop-off", () => {
  assert.deepEqual(validateBooking(readBooking((k) => base[k]), offered, now, copenhagenToDate), {});
});

test("validateBooking flags what the shop does not offer and missing fields", () => {
  const e = validateBooking({ ...base, category: "battery", brand: "samsung", serviceType: "home_visit", problem: "bad", contactPhone: "abc" },
    offered, now, copenhagenToDate);
  assert.deepEqual(e, { category: "required", brand: "required", serviceType: "required", problem: "tooShort", contactPhone: "phoneInvalid", street: "required", postcode: "required", city: "required" });
  const p = validateBooking({ ...base, serviceType: "pickup", postcode: "22" }, offered, now, copenhagenToDate);
  assert.deepEqual(p, { street: "required", postcode: "postcodeInvalid", city: "required" });
});

test("validateBooking checks the preferred time in Copenhagen time", () => {
  assert.equal(validateBooking({ ...base, preferredTime: "2026-12-04T12:30" }, offered, now, copenhagenToDate).preferredTime, "timePast");
  assert.equal(validateBooking({ ...base, preferredTime: "2026-12-04T13:30" }, offered, now, copenhagenToDate).preferredTime, undefined);
  assert.equal(validateBooking({ ...base, preferredTime: "tomorrow" }, offered, now, copenhagenToDate).preferredTime, "timeInvalid");
});

test("copenhagenToDate handles winter and summer time", () => {
  assert.equal(copenhagenToDate("2026-12-05T10:30").toISOString(), "2026-12-05T09:30:00.000Z");
  assert.equal(copenhagenToDate("2026-07-01T10:30").toISOString(), "2026-07-01T08:30:00.000Z");
  assert.equal(copenhagenToDate("2026-13-01T10:30"), null);
});

test("the repair starts only with an approved price or a listed price", () => {
  assert.equal(repairGate(49900, null), "ok");
  assert.equal(repairGate(null, null), "needsQuote");
  assert.equal(repairGate(null, "pending"), "waiting");
  assert.equal(repairGate(49900, "pending"), "waiting");
  assert.equal(repairGate(null, "approved"), "ok");
  assert.equal(repairGate(49900, "declined"), "declined");
});

test("shop steps follow the price rules", () => {
  assert.deepEqual(partnerNext("device_received", "dropoff", null, null), []);
  assert.deepEqual(partnerNext("device_received", "dropoff", 49900, null), ["in_repair"]);
  assert.deepEqual(partnerNext("device_received", "dropoff", null, "approved"), ["in_repair"]);
  assert.deepEqual(partnerNext("device_received", "dropoff", null, "declined"), ["ready_for_collection"]);
  assert.deepEqual(partnerNext("device_received", "pickup", null, "declined"), ["out_for_delivery"]);
  assert.deepEqual(partnerNext("technician_on_the_way", "home_visit", null, "declined"), ["completed"]);
  assert.deepEqual(partnerNext("in_repair", "dropoff", null, "declined"), ["repair_completed"]);
  assert.equal(canSendQuote("device_received"), true);
  assert.equal(canSendQuote("accepted"), false);
  assert.equal(canSendQuote("in_repair"), false);
});

test("the latest price ignores replaced ones", () => {
  assert.equal(latestQuote([]), null);
  assert.equal(latestQuote([{ id: 1, status: "approved" }, { id: 2, status: "withdrawn" }]).id, 1);
  assert.equal(latestQuote([{ id: 3, status: "pending" }, { id: 1, status: "declined" }]).id, 3);
});

test("preferred time is checked against opening hours", () => {
  const hours = [
    { weekday: 5, closed: false, opensAt: "10:00:00", closesAt: "18:00:00" },
    { weekday: 7, closed: true, opensAt: null, closesAt: null },
  ];
  assert.equal(openAt("2026-12-04T10:00", hours), "open"); // Friday
  assert.equal(openAt("2026-12-04T17:45", hours), "open");
  assert.equal(openAt("2026-12-04T18:00", hours), "outside");
  assert.equal(openAt("2026-12-04T08:30", hours), "outside");
  assert.equal(openAt("2026-12-06T12:00", hours), "closed"); // Sunday
  assert.equal(openAt("2026-12-05T12:00", hours), "unknown"); // Saturday not given
  assert.equal(openAt("", hours), "unknown");
});
