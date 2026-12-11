import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  toPaymentState, paymentReference, credentialPrefix, toMobilePayPhone, paymentActions,
} from "../../src/lib/payments/mobilepay-core.ts";

const agg = (a, c = 0, r = 0, x = 0) => ({
  authorizedAmount: { value: a }, capturedAmount: { value: c }, refundedAmount: { value: r }, cancelledAmount: { value: x },
});

test("MobilePay states map to ours", () => {
  assert.equal(toPaymentState({ state: "CREATED" }).state, "created");
  assert.equal(toPaymentState({ state: "ABORTED" }).state, "aborted");
  assert.equal(toPaymentState({ state: "EXPIRED" }).state, "expired");
  assert.equal(toPaymentState({ state: "AUTHORIZED", aggregate: agg(50000) }).state, "authorized");
  assert.equal(toPaymentState({ state: "AUTHORIZED", aggregate: agg(50000, 50000) }).state, "captured");
  assert.equal(toPaymentState({ state: "AUTHORIZED", aggregate: agg(50000, 50000, 50000) }).state, "refunded");
  assert.equal(toPaymentState({ state: "AUTHORIZED", aggregate: agg(50000, 50000, 1000) }).state, "captured");
  assert.equal(toPaymentState({ state: "TERMINATED", aggregate: agg(50000, 0, 0, 50000) }).state, "cancelled");
  assert.equal(toPaymentState({ state: "TERMINATED", aggregate: agg(0) }).state, "terminated");
  assert.equal(toPaymentState({ state: "WHAT" }).state, "failed");
  assert.deepEqual(toPaymentState({ state: "AUTHORIZED", aggregate: agg(1, 2, 3, 4) }).amounts, { authorized: 1, captured: 2, refunded: 3, cancelled: 4 });
});

test("payment references are valid MobilePay references", () => {
  const r = paymentReference("RNM-100023", 1700000000000);
  assert.match(r, /^[a-zA-Z0-9-]{8,64}$/);
  assert.ok(r.startsWith("rnm-rnm-100023-"));
  assert.match(paymentReference("Ø/ #weird", 1), /^[a-zA-Z0-9-]{8,64}$/);
  assert.ok(paymentReference("x".repeat(200)).length <= 64);
});

test("credential sets map to env names; bad names are refused", () => {
  assert.equal(credentialPrefix("main"), "MOBILEPAY_MAIN_");
  assert.equal(credentialPrefix("shop_2"), "MOBILEPAY_SHOP_2_");
  assert.equal(credentialPrefix("../x"), null);
  assert.equal(credentialPrefix(""), null);
});

test("phone for MobilePay has no plus", () => {
  assert.equal(toMobilePayPhone("+4512345678"), "4512345678");
  assert.equal(toMobilePayPhone(null), undefined);
});

test("shop actions follow the payment state and repair progress", () => {
  assert.deepEqual(paymentActions("authorized", false), { capture: false, cancel: true, refund: false });
  assert.deepEqual(paymentActions("authorized", true), { capture: true, cancel: true, refund: false });
  assert.deepEqual(paymentActions("captured", true), { capture: false, cancel: false, refund: true });
  assert.deepEqual(paymentActions("refunded", true), { capture: false, cancel: false, refund: false });
  assert.deepEqual(paymentActions("aborted", true), { capture: false, cancel: false, refund: false });
});

test("payment state is written only by the server role", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261212090000_mobilepay_payments.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke execute on function public\.record_job_payment_state\([^)]*\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.record_job_payment_state\([^)]*\) to service_role;/);
  assert.match(sql, /revoke insert, update, delete on public\.repair_job_payments from authenticated;/);
  assert.match(sql, /repair_job_payments_one_live/);
});

test("API keys are sealed and only open with the same server secret", async () => {
  const { sealKeys, openKeys, cleanKey } = await import("../../src/lib/payments/key-box.ts");
  const secret = "s".repeat(40);
  const keys = { clientId: "42a03799-ee48", clientSecret: "secret-value-1", subscriptionKey: "sub-key-value" };
  const box = sealKeys(keys, secret);
  assert.match(box, /^v1:/);
  assert.ok(!box.includes("secret-value-1") && !box.includes("42a03799"));
  assert.deepEqual(openKeys(box, secret), keys);
  assert.equal(openKeys(box, "x".repeat(40)), null, "another secret cannot open it");
  const parts = box.split(":"); parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "BB" : "AA");
  assert.equal(openKeys(parts.join(":"), secret), null, "tampering is detected");
  assert.notEqual(sealKeys(keys, secret), box, "a fresh IV each time");
  assert.throws(() => sealKeys(keys, "short"));
  assert.equal(cleanKey("  abcdefgh12 "), "abcdefgh12");
  assert.equal(cleanKey("has space inside"), null);
  assert.equal(cleanKey("short"), null);
});
