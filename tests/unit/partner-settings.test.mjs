// Unit tests for src/lib/partners/settings.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readProfile, validateProfile, readAddress, validateAddress, readHours, validateHours, toEwkt,
} from "../../src/lib/partners/settings.ts";

const getter = (o) => (k) => o[k];

test("profile: normalises and accepts good values", () => {
  const v = readProfile(getter({ displayName: " Fix ", email: "A@B.DK", website: "fix.dk", offersPickup: "on" }));
  assert.equal(v.displayName, "Fix");
  assert.equal(v.email, "a@b.dk");
  assert.equal(v.website, "https://fix.dk");
  assert.deepEqual(validateProfile(v), {});
});

test("profile: required, format and service errors", () => {
  const e = validateProfile(readProfile(getter({ email: "nope", phone: "abc", website: "http://x" })));
  assert.deepEqual(e, {
    displayName: "required", email: "emailInvalid", phone: "phoneInvalid",
    website: "websiteInvalid", services: "servicesRequired",
  });
});

test("address: radius must be one of the configured choices", () => {
  const radii = [5, 10];
  assert.deepEqual(validateAddress(readAddress(getter({ street: "Gade 1", postcode: "2200", city: "Kbh", radiusKm: "10" })), radii), {});
  assert.deepEqual(validateAddress(readAddress(getter({ street: "", postcode: "22", city: "", radiusKm: "7" })), radii), {
    street: "required", postcode: "postcodeInvalid", city: "required", radiusKm: "radiusInvalid",
  });
});

test("hours: closed days, seconds trimmed, invalid and reversed times", () => {
  const days = readHours(getter({
    "opens-1": "09:00:00", "closes-1": "17:30",
    "closed-2": "on", "opens-2": "09:00", "closes-2": "17:00",
    "opens-3": "18:00", "closes-3": "09:00",
    "opens-4": "9am", "closes-4": "17:00",
    "opens-5": "", "closes-5": "",
    "closed-6": "on", "closed-7": "on",
  }));
  assert.deepEqual(days[0], { weekday: 1, closed: false, opensAt: "09:00", closesAt: "17:30" });
  assert.deepEqual(days[1], { weekday: 2, closed: true, opensAt: null, closesAt: null });
  assert.deepEqual(validateHours(days), { 3: "closesBeforeOpens", 4: "timeInvalid", 5: "timeInvalid" });
});

test("toEwkt puts longitude first", () => {
  assert.equal(toEwkt(55.69, 12.55), "SRID=4326;POINT(12.55 55.69)");
});
