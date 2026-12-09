/** Commission rules: input checks shared by the admin page and its server actions. */
export const COMMISSION_KINDS = ["percent", "fixed"] as const;
export type CommissionKind = (typeof COMMISSION_KINDS)[number];

export type CommissionInput = {
  partnerId: string | null;
  categoryId: string | null;
  kind: CommissionKind;
  /** Basis points (1500 = 15 %) for a percentage, øre for a fixed amount; null when unreadable. */
  value: number | null;
  startsOn: string | null;
  endsOn: string | null;
  note: string;
};
export type CommissionProblem = "value" | "dates" | "note";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "12,5" or "12.5" → 1250 basis points; at most two decimals, 0–100. */
export function parsePercent(raw: string): number | null {
  const s = raw.trim().replace(/\s|%/g, "").replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const bp = Math.round(Number(s) * 100);
  return bp >= 0 && bp <= 10000 ? bp : null;
}

/** "149,50", "1.000" or "1000 kr." → øre; at most two decimals, 0–1,000,000 kr. */
export function parseKroner(raw: string): number | null {
  let s = raw.trim().replace(/\s|kr\.?/gi, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, ""); // Danish thousands
  s = s.replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const ore = Math.round(Number(s) * 100);
  return ore <= 100_000_000 ? ore : null;
}

const validDate = (v: string) => DATE.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().startsWith(v);

export function readCommission(get: (k: string) => unknown): CommissionInput {
  const s = (k: string) => String(get(k) ?? "").trim();
  const kind = COMMISSION_KINDS.find((k) => k === s("kind")) ?? "percent";
  const id = (k: string) => (UUID.test(s(k)) ? s(k) : null);
  const date = (k: string) => (s(k) ? s(k) : null);
  return {
    partnerId: id("partnerId"),
    categoryId: id("categoryId"),
    kind,
    value: kind === "percent" ? parsePercent(s("value")) : parseKroner(s("value")),
    startsOn: date("startsOn"),
    endsOn: date("endsOn"),
    note: s("note").replace(/\s+/g, " "),
  };
}

export function commissionProblem(c: CommissionInput): CommissionProblem | null {
  if (c.value === null) return "value";
  if ((c.startsOn && !validDate(c.startsOn)) || (c.endsOn && !validDate(c.endsOn))) return "dates";
  if (c.startsOn && c.endsOn && c.endsOn < c.startsOn) return "dates";
  if (c.note.length > 300) return "note";
  return null;
}

/** Shows a rule's value: "15 %" / "12,5 %" or "150 kr." / "149,50 kr." in the page's language. */
export function formatCommission(kind: CommissionKind, percentBp: number | null, fixedOre: number | null, locale: string) {
  const n = (v: number) => new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-GB", { maximumFractionDigits: 2, minimumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  return kind === "percent" ? `${n((percentBp ?? 0) / 100)} %` : `${n((fixedOre ?? 0) / 100)} kr.`;
}
