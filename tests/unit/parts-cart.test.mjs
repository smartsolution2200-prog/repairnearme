import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCart, decodeCart, encodeCart } from "../../src/lib/parts/cart.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("cart round-trips through the order page value", () => {
  const lines = [{ id: A, qty: 2 }, { id: B, qty: 1 }];
  assert.equal(encodeCart(lines), `${A}:2,${B}:1`);
  assert.deepEqual(decodeCart(encodeCart(lines)), lines);
});

test("cart drops bad ids, merges repeats and keeps quantities 1..20", () => {
  assert.deepEqual(cleanCart([{ id: "x", qty: 1 }, { id: A, qty: 0 }, { id: A, qty: 3 }, { id: B, qty: 99 }]), [{ id: A, qty: 4 }, { id: B, qty: 20 }]);
  assert.deepEqual(decodeCart(`${A}:abc,nope:2`), [{ id: A, qty: 1 }]);
  assert.deepEqual(cleanCart("not a list"), []);
  assert.deepEqual(decodeCart(null), []);
});

test("cart keeps at most 30 lines", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`, qty: 1 }));
  assert.equal(cleanCart(many).length, 30);
});
