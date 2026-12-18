import test from "node:test";
import assert from "node:assert/strict";
import { isLate, qrText, readCode, readKey, readKioskForm, shopStep, showCode } from "../../src/lib/kiosk/codes.ts";
import { qrData } from "../../src/lib/kiosk/qr.ts";

test("a scanned, typed or spaced code reads the same", () => {
  for (const s of [qrText("ABCD2345"), "abcd-2345", " ABCD 2345 ", showCode("ABCD2345")]) assert.equal(readCode(s), "ABCD2345");
  assert.equal(readCode("RNMKABCD"), "RNMKABCD");
});

test("a booking number is accepted, other text is not", () => {
  for (const s of ["RNM-2026-000123", "rnm2026000123", "#RNM-2026-000123"]) assert.equal(readCode(s), "RNM-2026-000123");
  for (const s of ["", "000123", "https://example.com", "ABCD234", "ABCD234O", "ABCD2341"]) assert.equal(readCode(s), null);
});

test("the app link gives its key, and only a whole key", () => {
  const k = "aB3_-".repeat(8) + "xyz";
  assert.equal(readKey(`https://repairnearme.dk/da/kiosk#k=${k}`), k);
  assert.equal(readKey(` ${k} `), k);
  assert.equal(readKey(k.slice(1)), null);
  assert.equal(readKey("https://repairnearme.dk/da/kiosk"), null);
});

test("late only while the device is not back", () => {
  const due = "2026-12-18T10:00:00Z";
  const after = Date.parse(due) + 1;
  assert.equal(isLate(due, "at_kiosk", after), true);
  assert.equal(isLate(due, "with_technician", after), true);
  assert.equal(isLate(due, "ready", after), false);
  assert.equal(isLate(due, "at_kiosk", after - 2), false);
  assert.equal(isLate(null, "at_kiosk", after), false);
});

test("the shop is told its next step", () => {
  assert.equal(shopStep("at_kiosk", "requested", false), "accept_first");
  assert.equal(shopStep("at_kiosk", "accepted", false), "at_kiosk");
  assert.equal(shopStep("with_technician", "in_repair", false), "with_technician");
  assert.equal(shopStep("with_technician", "repair_completed", false), "bring_back");
  assert.equal(shopStep("with_technician", "device_received", true), "bring_back");
  assert.equal(shopStep("with_technician", "cancelled", false), "bring_back");
});

const form = (over) => {
  const f = { name: "Kiosk", street: "Gade 1", postcode: "2200", city: "København N", kind: "fixed", amount: "25,50", hours: "48", active: "1", ...over };
  return readKioskForm((k) => f[k]);
};

test("the admin form gives whole ore or basis points", () => {
  assert.equal(form({}).fixed_ore, 2550);
  assert.equal(form({}).percent_bp, null);
  assert.equal(form({ kind: "percent", amount: "7.5" }).percent_bp, 750);
  assert.equal(form({ active: undefined }).active, false);
});

test("the admin form refuses wrong values", () => {
  for (const bad of [{ name: "" }, { postcode: "220" }, { postcode: "22000" }, { amount: "" }, { amount: "-5" }, { kind: "percent", amount: "101" }, { hours: "0" }, { hours: "1.5" }, { email: "x" }, { kind: "gift" }]) {
    assert.equal(form(bad), null, JSON.stringify(bad));
  }
});

test("a QR code is drawn with its quiet zone", () => {
  const q = qrData(qrText("ABCD2345"));
  assert.equal(q.size, 21 + 8);
  assert.match(q.path, /^M4 4h1v1h-1z/);
});
