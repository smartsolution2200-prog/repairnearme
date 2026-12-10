// Unit tests for src/lib/partners/part-grade.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { partGrade } from "../../src/lib/partners/part-grade.ts";

test("partGrade reads the shop's part name", () => {
  assert.equal(partGrade("Original"), "premium");
  assert.equal(partGrade("Apple Original service pack"), "premium");
  assert.equal(partGrade("OLED"), "smart");
  assert.equal(partGrade("Soft OLED"), "smart");
  assert.equal(partGrade("Premium"), "smart");
  assert.equal(partGrade("Incell"), "essential");
  assert.equal(partGrade("LCD"), "essential");
});

test("partGrade never calls a compatible part original", () => {
  assert.notEqual(partGrade("Ikke original"), "premium");
  assert.notEqual(partGrade("Non-original OLED"), "premium");
  assert.notEqual(partGrade("Copy of original"), "premium");
  assert.equal(partGrade("Compatible (not original)"), "essential");
});

test("partGrade leaves unknown or empty names without a tier", () => {
  assert.equal(partGrade(""), null);
  assert.equal(partGrade(null), null);
  assert.equal(partGrade("Med ramme"), null);
});
