/** SMS helpers without server dependencies (unit-tested). */
export const SMS_EVENTS = [
  "new_job", "quote_approved", "quote_declined", "cancelled",
  "accepted", "rejected", "technician_on_the_way", "device_received", "in_repair",
  "quote_sent", "repair_completed", "ready_for_collection", "out_for_delivery", "completed",
] as const;
export type SmsEvent = (typeof SMS_EVENTS)[number];

export function isSmsEvent(v: string): v is SmsEvent {
  return (SMS_EVENTS as readonly string[]).includes(v);
}

/** "+45 12 34 56 78", "12345678" or "0045 12345678" → "+4512345678"; null when it is not a usable number. */
export function toE164(raw: string): string | null {
  let s = raw.replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (/^\d{8}$/.test(s)) s = "+45" + s;
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}
