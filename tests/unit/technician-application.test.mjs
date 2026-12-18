// Unit tests for src/lib/technicians/validation.ts (run with `npm test`).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkTechFiles, looksLikeTechFile, missingForApproval, nextTechStatuses,
  readTechnicianApplication, toApplicationPayload, validateTechnicianApplication,
} from "../../src/lib/technicians/validation.ts";

const good = {
  fullName: " Ali  Tekniker ", phone: "+45 12 34 56 78", email: " Ali@Example.DK ", area: "2200 København N", cvr: "",
  yearsExperience: "4", experience: "Fire år hos et værksted med skærme og batterier.",
  ref1Name: "Ref En", ref1Phone: "11 22 33 44", ref2Name: "Ref To", ref2Phone: "55-66-77-88",
  ownTools: "yes", transport: "bike", consentRecord: "on", consentTest: "on", consentGdpr: "on",
};
const lists = { deviceTypes: ["smartphone", "smartphone", "tablet"], repairTypes: ["screen-replacement", "<bad>"] };
const read = (over = {}, listOver = {}) => {
  const d = { ...good, ...over };
  const l = { ...lists, ...listOver };
  return readTechnicianApplication((k) => d[k], (k) => l[k] ?? []);
};

test("a complete application passes and is normalised", () => {
  const v = read();
  assert.deepEqual(validateTechnicianApplication(v), {});
  assert.equal(v.fullName, "Ali Tekniker");
  assert.equal(v.email, "ali@example.dk");
  assert.equal(v.phone, "+4512345678");
  assert.equal(v.ref2Phone, "55667788");
  assert.deepEqual(v.deviceTypes, ["smartphone", "tablet"]);
  assert.deepEqual(v.repairTypes, ["screen-replacement"]);
  const p = toApplicationPayload(v);
  assert.equal(p.cvr, null);
  assert.equal(p.own_tools, true);
  assert.equal(p.years_experience, 4);
});

test("required fields, consents and choices", () => {
  const e = validateTechnicianApplication(read(
    { fullName: "", consentRecord: undefined, consentGdpr: "", ownTools: "maybe", transport: "boat", experience: "kort" },
    { deviceTypes: [], repairTypes: [] }));
  for (const k of ["fullName", "consentRecord", "consentGdpr", "ownTools", "transport", "experience", "deviceTypes", "repairTypes"]) {
    assert.equal(e[k], "required", k);
  }
  assert.equal(e.consentTest, undefined);
});

test("phone, CVR, e-mail and years are checked", () => {
  const e = validateTechnicianApplication(read({ phone: "123", cvr: "1234", email: "nope", yearsExperience: "99" }));
  assert.equal(e.phone, "invalid");
  assert.equal(e.cvr, "invalid");
  assert.equal(e.email, "invalid");
  assert.equal(e.yearsExperience, "invalid");
  assert.deepEqual(validateTechnicianApplication(read({ cvr: "1234 5678" })), {});
});

test("files: count, type, size and content", () => {
  assert.equal(checkTechFiles([]), "ok");
  assert.equal(checkTechFiles([{ size: 10, type: "application/pdf" }, { size: 10, type: "image/png" }]), "ok");
  assert.equal(checkTechFiles(Array(4).fill({ size: 10, type: "image/png" })), "tooMany");
  assert.equal(checkTechFiles([{ size: 11 * 1024 * 1024, type: "image/jpeg" }]), "invalid");
  assert.equal(checkTechFiles([{ size: 10, type: "application/zip" }]), "invalid");
  assert.equal(looksLikeTechFile(new TextEncoder().encode("%PDF-1.7 x"), "application/pdf"), true);
  assert.equal(looksLikeTechFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]), "image/jpeg"), true);
  assert.equal(looksLikeTechFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), "image/png"), true);
  assert.equal(looksLikeTechFile(new TextEncoder().encode("<html>....."), "application/pdf"), false);
});

test("vetting steps and what approval needs", () => {
  assert.deepEqual(nextTechStatuses("applied"), ["interview", "rejected"]);
  assert.deepEqual(nextTechStatuses("interview"), ["trial", "rejected"]);
  assert.deepEqual(nextTechStatuses("trial"), ["approved", "rejected"]);
  assert.deepEqual(nextTechStatuses("approved"), []);
  assert.deepEqual(nextTechStatuses("rejected"), []);
  assert.deepEqual(missingForApproval({ testResult: null, recordSeenOn: null, contractSignedOn: null, maxOpenJobs: null }), ["test", "record", "contract", "level"]);
  assert.deepEqual(missingForApproval({ testResult: "failed", recordSeenOn: "2026-12-17", contractSignedOn: "2026-12-17", maxOpenJobs: 2 }), ["test"]);
  assert.deepEqual(missingForApproval({ testResult: "passed", recordSeenOn: "2026-12-17", contractSignedOn: "2026-12-17", maxOpenJobs: 2 }), []);
});
