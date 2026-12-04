// Unit tests for src/lib/partners/team.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readInvite, readMemberRole, leavesNoOwner } from "../../src/lib/partners/team.ts";

const get = (o) => (k) => o[k];

test("readInvite lower-cases the email and accepts only manager or technician", () => {
  assert.deepEqual(readInvite(get({ email: "  Ana@Shop.DK ", role: "manager" })), {
    email: "ana@shop.dk", role: "manager", errors: {},
  });
  assert.deepEqual(readInvite(get({ email: "", role: "owner" })).errors, { email: "required", role: "required" });
  assert.equal(readInvite(get({ email: "not-an-email", role: "technician" })).errors.email, "emailInvalid");
  assert.equal(readInvite(get({ email: "a b@c.dk", role: "technician" })).errors.email, "emailInvalid");
  assert.equal(readInvite(get({ email: `${"a".repeat(250)}@c.dk`, role: "technician" })).errors.email, "emailInvalid");
});

test("readMemberRole allows the three roles only", () => {
  assert.equal(readMemberRole("owner"), "owner");
  assert.equal(readMemberRole("technician"), "technician");
  assert.equal(readMemberRole("admin"), null);
  assert.equal(readMemberRole(null), null);
});

test("leavesNoOwner protects the last active owner", () => {
  const team = [
    { member_id: "o1", role: "owner", active: true },
    { member_id: "m1", role: "manager", active: true },
    { member_id: "o2", role: "owner", active: false },
  ];
  assert.equal(leavesNoOwner(team, "o1", { role: "manager" }), true);
  assert.equal(leavesNoOwner(team, "o1", { active: false }), true);
  assert.equal(leavesNoOwner(team, "o1", { role: "owner" }), false);
  assert.equal(leavesNoOwner(team, "m1", { active: false }), false);
  const two = [...team, { member_id: "o3", role: "owner", active: true }];
  assert.equal(leavesNoOwner(two, "o1", { role: "technician" }), false);
});
