import { test } from "node:test";
import assert from "node:assert/strict";
import { factsFromName, partFits, plainDescription } from "../../src/lib/parts/product-text.ts";
import { mapProduct } from "../../src/lib/parts/core.ts";

test("supplier HTML becomes plain lines", () => {
  const html = '<ul class="description"> <li>High-quality Lens &amp; Ring</li>\n<li>Lifetime Warranty</li><li>iPhone 13 LCD</li></ul><script>alert(1)</script>{{block type="x"}}<p onclick="x">3&nbsp;pieces &lt;b&gt;</p>';
  assert.equal(plainDescription(html, "iPhone 13 LCD"), "High-quality Lens & Ring\n3 pieces <b>");
  assert.equal(plainDescription("iPhone 13 LCD.", "iPhone 13 LCD"), "");
  assert.equal(plainDescription(null, "x"), "");
});

test("facts written in the name", () => {
  const facts = (n, l = "da") => Object.fromEntries(factsFromName(n, l).map((f) => [f.key, f.value]));
  assert.deepEqual(facts("Data Cable US5001M USB-C To USB-C 100cm Black Retail Box"), { color: "Sort", connectors: "USB-C", length: "100 cm" });
  assert.deepEqual(facts("Case for iPhone 16 Pro Max Clear", "en"), { fits: "iPhone 16 Pro Max", color: "Clear" });
  assert.deepEqual(facts("Powerbank 10.000 mAh 22.5W"), { power: "22,5 W", capacity: "10.000 mAh" });
  assert.deepEqual(facts("Selfie stick M60"), {});
});

test("the product keeps the supplier's text and details", () => {
  const p = mapProduct({ entity_id: "5", name: "Lens", price: "1", description: "<p>Hi</p>", device_color_text: "Gold", apn: "661-1" });
  assert.equal(p.descriptionHtml, "<p>Hi</p>");
  assert.deepEqual(p.details, { color: "Gold", apn: "661-1" });
});

test("what it fits is complete or left out", () => {
  const fits = (n) => factsFromName(n, "en").find((f) => f.key === "fits")?.value;
  assert.equal(fits("Cable for iPhone 15, 16, 17 Series"), undefined);
  assert.equal(fits("Case iPhone 14 Pro / Pro Max"), undefined);
  assert.equal(fits("Case Galaxy S24/S25"), undefined);
  assert.equal(fits("Case iPhone 15 / iPhone 16"), "iPhone 15, iPhone 16");
  assert.equal(fits("Case iPhone 16, Black"), "iPhone 16");
  assert.equal(partFits("Replacement Battery For iPhone 12 / 12 Pro (Used OEM Pull: Grade B)"), "iPhone 12 / 12 Pro");
  assert.equal(partFits('LCD For iPad Pro 11" (2021) (Refurbished)'), 'iPad Pro 11" (2021)');
  assert.equal(partFits("Screwdriver set"), null);
});
