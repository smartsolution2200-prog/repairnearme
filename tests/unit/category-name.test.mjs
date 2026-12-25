import { test } from "node:test";
import assert from "node:assert/strict";
import { categorySearchName } from "../../src/lib/parts/category-name.ts";

const steps = (...names) => names.map((name, i) => ({ id: String(i), name }));

test("the brand is added to a model that lacks it", () => {
  assert.equal(categorySearchName(steps("Replacement Parts", "Apple", "iPhone", "iPhone 13")), "Apple iPhone 13");
  assert.equal(categorySearchName(steps("Replacement Parts", "Samsung", "S Series", "Samsung Galaxy S21")), "Samsung Galaxy S21");
  assert.equal(categorySearchName(steps("Replacement Parts", "Apple")), "Apple");
});

test("the same model in another group gets another name", () => {
  assert.equal(categorySearchName(steps("Accessories", "Apple", "iPhone 13")), "Apple iPhone 13 – Accessories");
  assert.equal(categorySearchName(steps("Accessories")), "Accessories");
  assert.equal(categorySearchName([]), "");
});
