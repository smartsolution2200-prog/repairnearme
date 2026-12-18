/** Kiosk codes, stages and form rules. Pure functions (unit-tested); the database decides every step. */

export const KIOSK_ACTIONS = ["receive", "to_technician", "receive_repaired", "hand_out", "hand_back"] as const;
export type KioskAction = (typeof KIOSK_ACTIONS)[number];
export type KioskStage = "awaiting_dropoff" | "at_kiosk" | "with_technician" | "ready" | "handed_out" | "handed_back";
export const KIOSK_BLOCKS = [
  "unknown", "other_kiosk", "done", "need_code", "need_shop_code", "need_customer_code",
  "cancelled", "not_accepted", "not_repaired", "unpaid",
] as const;
export type KioskBlock = (typeof KIOSK_BLOCKS)[number];

/** Job steps the kiosk registers by scanning; the shop has no buttons for them. */
export const KIOSK_STEPS: readonly string[] = ["device_received", "ready_for_collection", "completed"];

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
export const isKioskAction = (v: unknown): v is KioskAction => oneOf(KIOSK_ACTIONS, v);
export const isKioskBlock = (v: unknown): v is KioskBlock => oneOf(KIOSK_BLOCKS, v);

const CODE = /^[2-9A-HJKMNP-Z]{8}$/;

/** What the QR code holds: a prefix, so a random QR code is never mistaken for one of ours. */
export const qrText = (code: string) => `RNMK-${code}`;

/** "ABCD2345" → "ABCD-2345", easier to read aloud and type. */
export const showCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** A scanned QR code, a typed code or a booking number → what the database looks up; null when it is none of them. */
export function readCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s\-–.]/g, "");
  const ref = /^#?RNM(20\d{2})(\d{6})$/.exec(s);
  if (ref) return `RNM-${ref[1]}-${ref[2]}`;
  const code = s.length === 12 && s.startsWith("RNMK") ? s.slice(4) : s;
  return CODE.test(code) ? code : null;
}

/** The kiosk's secret from its app link (".../kiosk#k=<secret>") or the bare secret. */
export function readKey(raw: string): string | null {
  const s = raw.trim();
  const m = /#k=([A-Za-z0-9_-]{43})$/.exec(s) ?? /^([A-Za-z0-9_-]{43})$/.exec(s);
  return m ? m[1] : null;
}

/** Past the promised time and the repaired device is not back at the kiosk yet. */
export function isLate(dueAt: string | null, stage: string, now: number): boolean {
  return dueAt !== null && (stage === "at_kiosk" || stage === "with_technician") && Date.parse(dueAt) < now;
}

/** What the shop does now: a key into KioskJob.shop. `declined`: the customer said no to the price, so it goes back unrepaired. */
export function shopStep(stage: KioskStage, status: string, declined: boolean): KioskStage | "accept_first" | "bring_back" {
  if (stage === "at_kiosk" && status === "requested") return "accept_first";
  const ended = status === "cancelled" || status === "rejected";
  if (stage === "with_technician" && (ended || status === "repair_completed" || (status === "device_received" && declined))) return "bring_back";
  return stage;
}

const decimal = (raw: string) => {
  const s = raw.trim().replace(",", ".");
  return /^\d{1,6}(\.\d{1,2})?$/.test(s) ? Number(s) : null;
};

export type KioskForm = {
  name: string; street: string; postcode: string; city: string; phone: string | null; email: string | null; hours_note: string | null;
  commission_kind: "percent" | "fixed"; percent_bp: number | null; fixed_ore: number | null; turnaround_hours: number; active: boolean;
};

/** Reads the admin's kiosk form; null when a required field is missing or wrong. */
export function readKioskForm(get: (k: string) => unknown): KioskForm | null {
  const s = (k: string, max: number) => String(get(k) ?? "").trim().slice(0, max);
  const kind = s("kind", 10);
  const amount = decimal(s("amount", 12));
  const hours = Number(s("hours", 4));
  const place = { name: s("name", 100), street: s("street", 200), postcode: s("postcode", 5), city: s("city", 100) };
  const email = s("email", 200);
  if (place.name.length < 2 || place.street.length < 2 || !/^\d{4}$/.test(place.postcode) || !place.city) return null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if ((kind !== "percent" && kind !== "fixed") || amount === null || (kind === "percent" && amount > 100)) return null;
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) return null;
  const value = Math.round(amount * 100);
  return {
    ...place, phone: s("phone", 32) || null, email: email || null, hours_note: s("hoursNote", 300) || null,
    commission_kind: kind, percent_bp: kind === "percent" ? value : null, fixed_ore: kind === "fixed" ? value : null,
    turnaround_hours: hours, active: get("active") === "1",
  };
}
