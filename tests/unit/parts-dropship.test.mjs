// Unit tests for drop-shipping parts orders straight from the supplier
// (src/lib/parts/steps.ts). The database enforces the same paths
// (admin_update_parts_order). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOrderSteps, orderDirect, trackerIndex, trackerSteps } from "../../src/lib/parts/steps.ts";

test("drop-ship: all, some or none of the lines", () => {
  assert.equal(orderDirect("shipping", [true, true]), "all");
  assert.equal(orderDirect("shipping", [true, false]), "some");
  assert.equal(orderDirect("shipping", [false, false]), "none");
  assert.equal(orderDirect("shipping", []), "none");
  // Pickup orders never ship direct, whatever the ticks say.
  assert.equal(orderDirect("pickup", [true, true]), "none");
});

test("drop-ship: all direct skips received and packed", () => {
  assert.deepEqual(nextOrderSteps("paid", "shipping", "all"), ["ordered", "cancelled"]);
  assert.deepEqual(nextOrderSteps("ordered", "shipping", "all"), ["shipped", "cancelled"]);
  assert.deepEqual(trackerSteps("shipping", "all"), ["awaiting_payment", "paid", "ordered", "shipped", "completed"]);
  assert.equal(trackerIndex("shipped", "shipping", "all"), 3);
  assert.equal(trackerIndex("packed", "shipping", "all"), -1);
});

test("drop-ship: cannot be sent before it is ordered", () => {
  for (const d of ["all", "some", "none"]) {
    assert.ok(!nextOrderSteps("paid", "shipping", d).includes("shipped"), d);
    assert.ok(!nextOrderSteps("awaiting_payment", "shipping", d).includes("shipped"), d);
  }
});

test("drop-ship: some direct keeps our own path, without the stock shortcut", () => {
  assert.deepEqual(nextOrderSteps("paid", "shipping", "some"), ["ordered", "cancelled"]);
  assert.deepEqual(nextOrderSteps("ordered", "shipping", "some"), ["supplier_received", "cancelled"]);
  assert.deepEqual(nextOrderSteps("packed", "shipping", "some"), ["shipped", "cancelled"]);
  assert.deepEqual(trackerSteps("shipping", "some"), trackerSteps("shipping"));
  // Nothing changes for an ordinary order.
  assert.deepEqual(nextOrderSteps("paid", "shipping", "none"), ["ordered", "packed", "cancelled"]);
});
