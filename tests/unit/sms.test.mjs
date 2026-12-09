import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toE164, isSmsEvent, SMS_EVENTS } from "../../src/lib/notify/sms-text.ts";

test("phone numbers are normalised for the SMS provider", () => {
  assert.equal(toE164("+45 12 34 56 78"), "+4512345678");
  assert.equal(toE164("12345678"), "+4512345678");
  assert.equal(toE164("0045 1234-5678"), "+4512345678");
  assert.equal(toE164("+46 70 123 45 67"), "+46701234567");
  assert.equal(toE164("1234"), null);
  assert.equal(toE164("call me"), null);
});

test("only known events are sent", () => {
  assert.ok(isSmsEvent("accepted"));
  assert.ok(!isSmsEvent("requested"));
});

test("every event has a Danish and English text that fits a few SMS parts", () => {
  for (const f of ["messages/da.json", "messages/en.json"]) {
    const sms = JSON.parse(readFileSync(f, "utf8")).Sms;
    for (const e of SMS_EVENTS) {
      assert.ok(typeof sms[e] === "string", `${f} ${e}`);
      assert.ok(sms[e].length <= 150, `${f} ${e} is short`);
    }
  }
});
