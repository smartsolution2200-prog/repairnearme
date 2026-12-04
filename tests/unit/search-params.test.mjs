// Unit tests for src/lib/search/params.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesServices, parseSearchParams } from "../../src/lib/search/params.ts";

const RADII = [5, 2, 10, 25];

test("empty query gives defaults", () => {
  assert.deepEqual(parseSearchParams({}, RADII), {
    q: null, point: null, radiusKm: 5, services: [], category: null, brand: null, device: null,
  });
});

test("q is trimmed, cleaned of control characters and capped", () => {
  assert.equal(parseSearchParams({ q: "  2200\nKøbenhavn  " }, RADII).q, "2200 København");
  assert.equal(parseSearchParams({ q: "x" }, RADII).q, null);
  assert.equal(parseSearchParams({ q: "a".repeat(500) }, RADII).q.length, 200);
  assert.equal(parseSearchParams({ q: ["first", "second"] }, RADII).q, "first");
});

test("coordinates must be numbers inside Denmark and are rounded", () => {
  assert.deepEqual(parseSearchParams({ lat: "55.676098765", lng: "12.568337" }, RADII).point,
    { lat: 55.6761, lng: 12.56834 });
  assert.equal(parseSearchParams({ lat: "51.5", lng: "-0.12" }, RADII).point, null); // London
  assert.equal(parseSearchParams({ lat: "abc", lng: "12" }, RADII).point, null);
  assert.equal(parseSearchParams({ lat: "55.6" }, RADII).point, null);
  assert.equal(parseSearchParams({ lat: "", lng: "" }, RADII).point, null);
});

test("radius must be one of the allowed values", () => {
  assert.equal(parseSearchParams({ radius: "10" }, RADII).radiusKm, 10);
  assert.equal(parseSearchParams({ radius: "1000" }, RADII).radiusKm, 5);
  assert.equal(parseSearchParams({ radius: "-2" }, RADII).radiusKm, 5);
});

test("service filters: known values only, no duplicates", () => {
  assert.deepEqual(
    parseSearchParams({ service: ["pickup", "pickup", "teleport", "homeVisit"] }, RADII).services,
    ["pickup", "homeVisit"],
  );
  assert.deepEqual(parseSearchParams({ service: "dropoff" }, RADII).services, ["dropoff"]);
});

test("category and brand must be slugs", () => {
  const s = parseSearchParams({ category: "screen-replacement", brand: "<script>" }, RADII);
  assert.equal(s.category, "screen-replacement");
  assert.equal(s.brand, null);
});

test("matchesServices requires every chosen service", () => {
  const p = { offersDropoff: true, offersPickup: false, offersHomeVisit: true };
  assert.equal(matchesServices(p, []), true);
  assert.equal(matchesServices(p, ["dropoff", "homeVisit"]), true);
  assert.equal(matchesServices(p, ["dropoff", "pickup"]), false);
});

test("device is trimmed, cleaned and capped", () => {
  assert.equal(parseSearchParams({ device: "  iPhone 11\n" }, RADII).device, "iPhone 11");
  assert.equal(parseSearchParams({ device: "x".repeat(200) }, RADII).device.length, 80);
  assert.equal(parseSearchParams({ device: "   " }, RADII).device, null);
});
