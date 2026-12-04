// Unit tests for src/lib/admin/catalogue.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { toSlug, readCatalogueItem, catalogueProblem } from "../../src/lib/admin/catalogue.ts";

const form = (o) => (k) => o[k];

test("toSlug makes database-safe slugs, including Danish letters", () => {
  assert.equal(toSlug("Skærm & glas"), "skaerm-glas");
  assert.equal(toSlug("  Ørestad Åbning "), "oerestad-aabning");
  assert.equal(toSlug("Café — Repair!"), "cafe-repair");
  assert.equal(toSlug("---"), "");
});

test("readCatalogueItem tidies input and fills the slug from the English name", () => {
  assert.deepEqual(readCatalogueItem(form({ nameDa: " Vandskade ", nameEn: "Water  damage", slug: "", sortOrder: " 5 " })),
    { nameDa: "Vandskade", nameEn: "Water damage", slug: "water-damage", sortOrder: 5 });
  assert.equal(readCatalogueItem(form({ nameDa: "A", nameEn: "B", sortOrder: "" })).sortOrder, 0);
  assert.ok(Number.isNaN(readCatalogueItem(form({ nameDa: "A", nameEn: "B", sortOrder: "1.5" })).sortOrder));
});

test("catalogueProblem matches the database limits", () => {
  const ok = { nameDa: "Vandskade", nameEn: "Water damage", slug: "water-damage", sortOrder: 0 };
  assert.equal(catalogueProblem(ok, true), null);
  assert.equal(catalogueProblem({ ...ok, nameDa: "" }, true), "nameDa");
  assert.equal(catalogueProblem({ ...ok, nameEn: "x".repeat(121) }, true), "nameEn");
  assert.equal(catalogueProblem({ ...ok, slug: "" }, true), "slug");
  assert.equal(catalogueProblem({ ...ok, slug: "" }, false), null);
  assert.equal(catalogueProblem({ ...ok, sortOrder: NaN }, true), "sortOrder");
});
