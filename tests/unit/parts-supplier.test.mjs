import { test } from "node:test";
import assert from "node:assert/strict";
import { mapProduct, productRows, flattenCategories, oauthHeader, signedHeader, parseTokenReply, safeImageUrl } from "../../src/lib/parts/core.ts";

test("maps a MobileSentrix product", () => {
  const p = mapProduct({ entity_id: "501", sku: "IP13-LCD", name: "iPhone 13 LCD", price: "39.95", qty: "4", category_ids: ["12", "13"], image_url: "https://static.mobilesentrix.eu/a.jpg" });
  assert.equal(p.supplierId, "501");
  assert.equal(p.costCents, 3995);
  assert.equal(p.inStock, true);
  assert.deepEqual(p.categoryIds, ["12", "13"]);
  assert.equal(p.imageUrl, "https://static.mobilesentrix.eu/a.jpg");
});

test("stock flag without quantity, bad rows dropped", () => {
  assert.equal(mapProduct({ id: 7, title: "X", is_in_stock: "0" }).inStock, false);
  assert.equal(mapProduct({ id: 7, title: "X", is_in_stock: "1" }).inStock, true);
  assert.equal(mapProduct({ title: "no id" }), null);
  assert.equal(mapProduct({ id: "a b", title: "bad id" }), null);
  assert.equal(mapProduct({ id: 8, title: "free", price: 0 }).costCents, null);
});

test("only https MobileSentrix pictures", () => {
  assert.equal(safeImageUrl("http://static.mobilesentrix.com/a.jpg"), null);
  assert.equal(safeImageUrl("https://evil.example/a.jpg"), null);
  assert.ok(safeImageUrl("https://www.mobilesentrix.com/a.jpg"));
});

test("product list shapes", () => {
  assert.equal(productRows({ data: [{ id: 1 }, { id: 2 }] }).length, 2);
  assert.equal(productRows({ data: { items: [{ id: 1 }] } }).length, 1);
  assert.equal(productRows({ "1": { entity_id: 1 }, "2": { entity_id: 2 } }).length, 2);
  assert.equal(productRows({ data: { entity_id: 5 } }).length, 1);
});

test("category tree is flattened with parents and depth", () => {
  const c = flattenCategories({ data: [{ id: 1, name: "Apple", children: [{ id: 2, name: "iPhone", children_data: [{ id: 3, name: "iPhone 13" }] }] }] });
  assert.deepEqual(c.map((x) => [x.id, x.parentId, x.depth]), [["1", null, 0], ["2", "1", 1], ["3", "2", 2]]);
});

test("OAuth PLAINTEXT header and sign-in URL", () => {
  const h = oauthHeader({ consumerKey: "ck", consumerSecret: "c&s", accessToken: "at", accessTokenSecret: "as" }, "n1", 1700000000000);
  assert.match(h, /^OAuth /);
  assert.match(h, /oauth_signature="c%2526s%26as"/);
  assert.match(h, /oauth_timestamp="1700000000"/);
});

test("HMAC-SHA1 matches the OAuth 1.0 spec example (appendix A.5)", () => {
  const h = signedHeader("GET", "http://photos.example.net/photos?file=vacation.jpg&size=original", "dpf43f3p2l4k3l03", "kd94hf93k423kf44",
    { key: "nnch734d00sl2jdk", secret: "pfkkdhi9sl3r4s00" }, {}, "kllo9940pd9333jh", 1191242096000);
  assert.match(h, /oauth_signature="tR3%2BTy81lMeYAr%2FFid0kMTYa%2FWM%3D"/);
});

test("token replies", () => {
  assert.deepEqual(parseTokenReply("oauth_token=a1&oauth_token_secret=b2&oauth_callback_confirmed=true"), { key: "a1", secret: "b2" });
  assert.deepEqual(parseTokenReply('{"oauth_token":"a","oauth_token_secret":"b"}'), { key: "a", secret: "b" });
  assert.equal(parseTokenReply("oauth_problem=signature_invalid"), null);
});

test("MobileSentrix .eu product shape (object keyed by id, customer_price, in_stock_qty)", () => {
  const rows = productRows({ "122772": { entity_id: 122772, sku: "107082074715", status: 1, name: "Battery Tag-On Flex Cable For iPhone 13", is_in_stock: "1",
    category_ids: [1, 2, 119, 165], final_price_without_tax: 4.38, customer_price: 4.2, display_currency: "EUR", is_saleable: true, in_stock_qty: 2,
    image_url: "https://static.mobilesentrix.eu/catalog/product/small_image/1/7/x.webp", model_text: ["iPhone 13", "iPhone 13 Mini"], manufacturer_text: "Apple" } });
  const p = mapProduct(rows[0]);
  assert.equal(p.costCents, 420);
  assert.equal(p.quantity, 2);
  assert.equal(p.inStock, true);
  assert.equal(p.model, "iPhone 13, iPhone 13 Mini");
  assert.ok(p.categoryIds.includes("165"));
  assert.equal(mapProduct({ entity_id: 1, name: "x", customer_price: 5, display_currency: "USD" }).costCents, null);
  assert.equal(mapProduct({ entity_id: 1, name: "x", in_stock_qty: 3, is_saleable: false }).inStock, false);
});

test("one-level category replies get parent and depth", () => {
  const top = flattenCategories([{ entity_id: 165, name: "Replacement Parts", has_children: true, is_active: "1" }, { entity_id: 9, name: "Off", is_active: "0" }]);
  assert.deepEqual(top.map((c) => [c.id, c.hasChildren]), [["165", true]]);
  const kids = flattenCategories([{ entity_id: 756, name: "Apple", has_children: true }], "165", 1);
  assert.deepEqual([kids[0].parentId, kids[0].depth], ["165", 1]);
});
