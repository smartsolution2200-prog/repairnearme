import { test } from "node:test";
import assert from "node:assert/strict";
import { TONES, toneFor, toneAt } from "../../src/lib/category-colors.ts";

test("known groups and repair types have fixed colours", () => {
  assert.equal(toneFor("iphone"), TONES.pink);
  assert.equal(toneFor("battery-replacement"), TONES.mint);
  assert.equal(toneFor("IPHONE"), TONES.pink);
});

test("unknown keys get a stable colour from the palette", () => {
  const a = toneFor("brand-new-thing");
  assert.equal(toneFor("brand-new-thing"), a);
  assert.ok(Object.values(TONES).includes(a));
  assert.equal(toneAt(0), toneAt(Object.keys(TONES).length));
});
