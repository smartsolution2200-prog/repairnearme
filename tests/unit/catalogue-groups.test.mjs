// Unit tests for src/lib/catalogue-groups.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupModels } from "../../src/lib/catalogue-groups.ts";

const m = (id, brand, deviceType, slug, series = null) => ({ id, slug, name: slug, series, brand, deviceType });

test("groupModels groups by brand and type, iPhone/Samsung/iPad first", () => {
  const models = [
    m("1", "apple", "ipad", "ipad-air"),
    m("2", "apple", "smartphone", "iphone-17"),
    m("3", "apple", "smartphone", "iphone-16"),
    m("4", "xiaomi", "smartphone", "redmi-13"),
    m("5", "samsung", "smartphone", "galaxy-s25"),
    m("6", "samsung", "tablet", "tab-s9"),
  ];
  const images = new Map([["apple/iphone-16", "img16"], ["samsung/galaxy-s25", "s25"]]);
  const groups = groupModels(models, images, new Map([["samsung", "Samsung"], ["xiaomi", "Xiaomi"]]), new Map([["tablet", "Tablets"]]));
  assert.deepEqual(groups.map((g) => g.key), ["iphone", "samsung", "ipad", "xiaomi", "samsung-tablet"]);
  assert.deepEqual(groups.map((g) => g.label), ["iPhone", "Samsung", "iPad", "Xiaomi", "Samsung tablets"]);
  // Newest model with a picture.
  assert.equal(groups[0].image, "img16");
  assert.equal(groups[0].models.length, 2);
  assert.equal(groups[2].image, null);
});

test("groupModels returns nothing for an empty catalogue", () => {
  assert.deepEqual(groupModels([], new Map()), []);
});

test("groupModels names other-brand groups by device type only", () => {
  const models = [m("1", "other", "laptop", "x")];
  const groups = groupModels(models, new Map(), new Map([["other", "Andre mærker"]]), new Map([["laptop", "Bærbare computere"]]));
  assert.equal(groups[0].key, "other-laptop");
  assert.equal(groups[0].label, "Bærbare computere");
});
