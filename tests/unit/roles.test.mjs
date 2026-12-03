// Unit tests for the role rules in src/lib/auth/roles.ts.
// Run with `npm test` (Node's built-in test runner; Node 22.18+ strips the
// TypeScript types itself, so no extra dependency is needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccess,
  parsePartnerMemberships,
  parsePlatformRoles,
} from "../../src/lib/auth/roles.ts";

const partnerRow = (over = {}) => ({
  role: "owner",
  partner: { id: "p1", display_name: "Fix A/S", status: "pending" },
  ...over,
});

test("platform roles: keeps known codes once, drops unknown ones", () => {
  assert.deepEqual(
    parsePlatformRoles([
      { role_code: "customer" },
      { role_code: "admin" },
      { role_code: "admin" },
      { role_code: "superuser" },
      { role_code: "partner_owner" },
      null,
    ]).sort(),
    ["admin", "customer"],
  );
  assert.deepEqual(parsePlatformRoles(null), []);
  assert.deepEqual(parsePlatformRoles("admin"), []);
});

test("partner memberships: parses object and array embeds", () => {
  assert.deepEqual(parsePartnerMemberships([partnerRow()]), [
    { partnerId: "p1", displayName: "Fix A/S", status: "pending", role: "owner" },
  ]);
  const arrayEmbed = partnerRow({
    role: "technician",
    partner: [{ id: "p2", display_name: "B", status: "approved" }],
  });
  assert.equal(parsePartnerMemberships([arrayEmbed])[0].role, "technician");
});

test("partner memberships: bad rows never grant access", () => {
  const rows = [
    partnerRow({ role: "admin" }),
    partnerRow({ partner: null }),
    partnerRow({ partner: [] }),
    partnerRow({ partner: { id: "p1", display_name: "X", status: "deleted" } }),
    partnerRow({ partner: { id: 5, display_name: "X", status: "approved" } }),
    null,
  ];
  assert.deepEqual(parsePartnerMemberships(rows), []);
  assert.deepEqual(parsePartnerMemberships(undefined), []);
});

test("canAccess: customer area for every signed-in user", () => {
  assert.equal(canAccess({ platformRoles: [], partners: [] }, "customer"), true);
});

test("canAccess: partner area only for partner members", () => {
  const none = { platformRoles: ["customer", "admin"], partners: [] };
  assert.equal(canAccess(none, "partner"), false);
  const member = {
    platformRoles: ["customer"],
    partners: parsePartnerMemberships([partnerRow()]),
  };
  assert.equal(canAccess(member, "partner"), true);
});

test("canAccess: admin area only for the admin role", () => {
  assert.equal(canAccess({ platformRoles: ["customer"], partners: [] }, "admin"), false);
  assert.equal(canAccess({ platformRoles: ["driver"], partners: [] }, "admin"), false);
  const owner = { platformRoles: ["customer"], partners: parsePartnerMemberships([partnerRow()]) };
  assert.equal(canAccess(owner, "admin"), false);
  assert.equal(canAccess({ platformRoles: ["admin"], partners: [] }, "admin"), true);
});
