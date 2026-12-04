// Unit tests for src/lib/business/validation.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readCompany, validateCompany, isInviteEmail, toCompanies, readDevice, deviceProblem, toDevice } from "../../src/lib/business/validation.ts";

const form = (o) => (k) => o[k];
const ok = { name: "Firma A/S", cvr: "12345678", street: "Gade 1", postcode: "2200", city: "København N", invoiceEmail: "faktura@firma.dk" };

test("readCompany tidies the fields", () => {
  const c = readCompany(form({ name: "  Firma   A/S ", cvr: "12 34-56 78", street: " Gade 1", postcode: "22 00", city: "København N", invoiceEmail: " Faktura@Firma.DK " }));
  assert.deepEqual(c, ok);
});

test("validateCompany matches the database rules", () => {
  assert.deepEqual(validateCompany(ok), {});
  assert.deepEqual(validateCompany({ name: "", cvr: "", street: "", postcode: "", city: "", invoiceEmail: "" }),
    { name: "required", cvr: "required", street: "required", postcode: "required", city: "required", invoiceEmail: "required" });
  assert.deepEqual(validateCompany({ ...ok, cvr: "1234567", postcode: "123", invoiceEmail: "nope", name: "A" }),
    { name: "tooShort", cvr: "cvrInvalid", postcode: "postcodeInvalid", invoiceEmail: "emailInvalid" });
});

test("isInviteEmail and toCompanies", () => {
  assert.equal(isInviteEmail("a@b.dk"), true);
  assert.equal(isInviteEmail("a b@c.dk"), false);
  const rows = [
    { business_id: "2", role: "employee", business: { name: "Zeta", cvr: "1", street: "s", postcode: "p", city: "c", invoice_email: "e" } },
    { business_id: "1", role: "owner", business: [{ name: "Alfa", cvr: "2", street: "s", postcode: "p", city: "c", invoice_email: "e" }] },
    { business_id: "3", role: "boss", business: { name: "Bad" } },
    { business_id: "4", role: "admin", business: null },
  ];
  assert.deepEqual(toCompanies(rows).map((c) => [c.id, c.name, c.role]), [["1", "Alfa", "owner"], ["2", "Zeta", "employee"]]);
});

test("company devices: read, check and map", () => {
  const d = readDevice(form({ label: "  Reception   phone ", brand: "apple", deviceModel: " iPhone 13 ", serialNumber: " AB 12 ", assignedTo: "Anna", notes: " note " }));
  assert.deepEqual(d, { label: "Reception phone", brand: "apple", deviceModel: "iPhone 13", serialNumber: "AB12", assignedTo: "Anna", notes: "note" });
  assert.equal(deviceProblem(d), null);
  assert.equal(deviceProblem({ ...d, label: "" }), "label");
  assert.equal(deviceProblem({ ...d, serialNumber: "x".repeat(65) }), "serialNumber");
  assert.equal(deviceProblem({ ...d, notes: "x".repeat(501) }), "notes");
  const m = toDevice({ id: "1", business_id: "b", label: "L", device_model: null, serial_number: "S", assigned_to: null, notes: null, active: false, brand: [{ slug: "apple" }] });
  assert.deepEqual(m, { id: "1", businessId: "b", label: "L", brand: "apple", deviceModel: null, serialNumber: "S", assignedTo: null, notes: null, active: false });
});
