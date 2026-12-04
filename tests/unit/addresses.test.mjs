// Unit tests for src/lib/addresses/validation.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readAddress, validateAddress, addressLine, toSavedAddress } from "../../src/lib/addresses/validation.ts";

const form = (o) => (k) => o[k];

test("readAddress trims and reads the default box", () => {
  const a = readAddress(form({ label: "  Hjem ", street: " Nørrebrogade   1 ", postcode: " 22 00", city: "København N", isDefault: "on" }));
  assert.deepEqual(a, { label: "Hjem", street: "Nørrebrogade 1", postcode: "2200", city: "København N", isDefault: true });
  assert.equal(readAddress(form({})).isDefault, false);
});

test("validateAddress checks Danish addresses", () => {
  assert.deepEqual(validateAddress({ label: "", street: "", postcode: "", city: "", isDefault: false }),
    { street: "required", postcode: "required", city: "required" });
  assert.deepEqual(validateAddress({ label: "", street: "Gade 1", postcode: "123", city: "By", isDefault: false }), { postcode: "postcodeInvalid" });
  assert.deepEqual(validateAddress({ label: "x".repeat(61), street: "Gade 1", postcode: "2200", city: "By", isDefault: false }), { label: "tooLong" });
  assert.deepEqual(validateAddress({ label: "", street: "Gade 1", postcode: "2200", city: "By", isDefault: false }), {});
});

test("addressLine and toSavedAddress", () => {
  const a = toSavedAddress({ id: "1", label: null, street: "Gade 1", postcode: "2200", city: "By", is_default: true });
  assert.equal(a.isDefault, true);
  assert.equal(addressLine(a), "Gade 1, 2200 By");
  assert.equal(addressLine({ ...a, label: "Hjem" }), "Hjem: Gade 1, 2200 By");
});
