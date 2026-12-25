import { test } from "node:test";
import assert from "node:assert/strict";
import { oneAddress } from "../../src/lib/one-address.ts";

const BASE = "https://repairnearme.dk";
const go = (host, visitor = '{"scheme":"https"}', path = "/da/repairs?q=1") => oneAddress(BASE, host, visitor, path);

test("other names and plain http go to the one secure address", () => {
  assert.equal(go("www.repairnearme.dk"), "https://repairnearme.dk/da/repairs?q=1");
  assert.equal(go("ny.repairnearme.dk", null), "https://repairnearme.dk/da/repairs?q=1");
  assert.equal(go("repairnearme.dk", '{"scheme":"http"}'), "https://repairnearme.dk/da/repairs?q=1");
});

test("the right address, previews and local use are left alone", () => {
  assert.equal(go("repairnearme.dk"), null);
  assert.equal(go("repairnearme.dk", null), null); // unknown is never redirected, so no loops
  assert.equal(go("localhost:3000", '{"scheme":"http"}'), null);
  assert.equal(go("repairnearme-hobby.vercel.app"), null);
  assert.equal(go("evilrepairnearme.dk", '{"scheme":"http"}'), null);
  assert.equal(go(null), null);
  assert.equal(oneAddress("http://127.0.0.1:3100", "www.127.0.0.1", null, "/"), null);
});

test("the path can never change the site", () => {
  assert.equal(new URL(go("www.repairnearme.dk", null, "//evil.example/x")).hostname, "repairnearme.dk");
});
