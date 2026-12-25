// Unit tests for src/lib/partners/validation.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readApplication, validateApplication } from "../../src/lib/partners/validation.ts";

const good = {
  legalName: "Fix Nørrebro ApS", displayName: "Fix Nørrebro", cvr: "1234 5678",
  contactName: "Ann Owner", email: " Shop@Fix.DK ", phone: "+45 11 22 33 44",
  website: "fix.dk", description: "We fix phones", street: "Nørrebrogade 1",
  postcode: "2200", city: "København N", offersDropoff: "on",
};
const read = (over = {}) => {
  const data = { ...good, ...over };
  return readApplication((k) => data[k], data.trades ?? ["tiling"], [5, 25]);
};

test("a complete application passes and is normalised", () => {
  const v = read();
  assert.deepEqual(validateApplication(v), {});
  assert.equal(v.cvr, "12345678");
  assert.equal(v.email, "shop@fix.dk");
  assert.equal(v.website, "https://fix.dk");
  assert.equal(v.offersDropoff, true);
  assert.equal(v.offersPickup, false);
});

test("required fields", () => {
  const e = validateApplication(read({ legalName: "", contactName: "  ", street: undefined }));
  assert.equal(e.legalName, "required");
  assert.equal(e.contactName, "required");
  assert.equal(e.street, "required");
});

test("CVR, postcode, email, phone and website formats", () => {
  const e = validateApplication(read({
    cvr: "1234567", postcode: "22000", email: "nope", phone: "call me", website: "javascript:alert(1)",
  }));
  assert.equal(e.cvr, "cvrInvalid");
  assert.equal(e.postcode, "postcodeInvalid");
  assert.equal(e.email, "emailInvalid");
  assert.equal(e.phone, "phoneInvalid");
  assert.equal(e.website, "websiteInvalid");
});

test("optional fields may be empty", () => {
  assert.deepEqual(validateApplication(read({ phone: "", website: "", description: "" })), {});
});

test("length limits", () => {
  const e = validateApplication(read({ description: "x".repeat(2001), displayName: "y".repeat(121) }));
  assert.equal(e.description, "tooLong");
  assert.equal(e.displayName, "tooLong");
});

test("at least one service option", () => {
  assert.equal(validateApplication(read({ offersDropoff: undefined })).services, "servicesRequired");
  assert.deepEqual(validateApplication(read({ offersDropoff: undefined, offersHomeVisit: "on" })), {});
});

test("control characters are stripped", () => {
  assert.equal(read({ city: "Køben\u0000havn" }).city, "København");
});

test("trades are needed, and only known distances count", () => {
  assert.deepEqual(validateApplication(read({ trades: [] })), { trades: "tradesRequired" });
  assert.deepEqual(read({ trades: ["tiling", "tiling", "Bad Slug", 7] }).trades, ["tiling"]);
  assert.equal(read({ radiusKm: "25" }).radiusKm, 25);
  assert.equal(read({ radiusKm: "9999" }).radiusKm, 0);
});
