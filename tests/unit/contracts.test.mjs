// Unit tests for the contracts (src/lib/contracts): text, next step and PDF. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { contractPdf } from "../../src/lib/contracts/pdf.ts";
import { contractBlocks, contractStep, isContractKind } from "../../src/lib/contracts/text.ts";

test("contract text: title, headings, points and paragraphs", () => {
  assert.deepEqual(contractBlocks("# Aftale\r\n\n## 1. Ansvar\nTekst.\n- en\n- to\n\nMere."), [
    { type: "title", text: "Aftale" }, { type: "heading", text: "1. Ansvar" }, { type: "text", text: "Tekst." },
    { type: "list", items: ["en", "to"] }, { type: "text", text: "Mere." },
  ]);
  assert.equal(isContractKind("kiosk"), true);
  assert.equal(isContractKind("customer"), false);
});

test("contract step: check, sign, sign again and wait", () => {
  const current = { id: "v2", version: 2, body_da: "", body_en: "" };
  const signed = (version_id) => [{ id: "s", version_id, version: 1, signer_name: "A", signed_at: "" }];
  const base = { checked_at: null, current, signatures: [], stage: "pending" };
  assert.equal(contractStep(base), "check");
  assert.equal(contractStep({ ...base, checked_at: "x" }), "sign");
  assert.equal(contractStep({ ...base, checked_at: "x", signatures: signed("v1") }), "sign");
  assert.equal(contractStep({ ...base, signatures: signed("v2") }), "signed");
  assert.equal(contractStep({ ...base, current: null }), "notOpen");
  assert.equal(contractStep({ ...base, checked_at: "x", stage: "suspended" }), "paused");
});

test("contract PDF: long texts take more pages and odd characters do not break it", async () => {
  const box = { heading: "Underskrift", lines: ["Navn: Åse Ærø 🙂", "a".repeat(300)] };
  const short = await PDFDocument.load(await contractPdf(contractBlocks("# Aftale\n- punkt"), box, "Version 1"));
  assert.equal(short.getPageCount(), 1);
  assert.equal(short.getTitle(), "Aftale");
  const long = await PDFDocument.load(await contractPdf(contractBlocks(`# Aftale\n${"En lang linje med tekst om ansvar. ".repeat(400)}`), box, "Version 1"));
  assert.ok(long.getPageCount() > 2);
});
