/**
 * Monthly commission statements: grouping and totals shared by the shop page,
 * the admin page and the admin CSV export. The amounts come from
 * commission_entries, written by the database when a job is completed.
 */
export type CommissionEntry = {
  completed_on: string;
  base_ore: number | null;
  commission_ore: number | null;
  invoiced_at: string | null;
  paid_at: string | null;
};
export type StatementState = "open" | "invoiced" | "paid";
export type Statement = {
  month: string;
  jobs: number;
  baseOre: number;
  commissionOre: number;
  /** Completed jobs with no price, so no percent commission could be worked out. */
  missingPrice: number;
  state: StatementState;
};

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** "2026-12" when valid, else null. */
export function parseMonth(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  return MONTH.test(s) ? s : null;
}

/** "2026-12-09" → "2026-12". */
export const monthOf = (day: string) => day.slice(0, 7);

/** First day of the month and first day of the next month, as "YYYY-MM-DD". */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { from: `${month}-01`, to: `${next}-01` };
}

/** The month a day falls in, in Copenhagen time. */
export function currentMonth(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit" }).format(now);
}

export function summarize(month: string, entries: CommissionEntry[]): Statement {
  let baseOre = 0, commissionOre = 0, missingPrice = 0;
  for (const e of entries) {
    baseOre += e.base_ore ?? 0;
    commissionOre += e.commission_ore ?? 0;
    if (e.commission_ore === null) missingPrice += 1;
  }
  const state: StatementState = entries.length && entries.every((e) => e.paid_at)
    ? "paid"
    : entries.length && entries.every((e) => e.invoiced_at) ? "invoiced" : "open";
  return { month, jobs: entries.length, baseOre, commissionOre, missingPrice, state };
}

/** One statement per month, newest first. */
export function statementsByMonth(entries: CommissionEntry[]): Statement[] {
  const groups = new Map<string, CommissionEntry[]>();
  for (const e of entries) {
    const m = monthOf(e.completed_on);
    groups.set(m, [...(groups.get(m) ?? []), e]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([m, es]) => summarize(m, es));
}

/** CSV for Excel in Denmark: semicolons, quoted where needed, with a BOM so æøå show. */
export function toCsv(rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    // A leading = + - @ would run as a formula in Excel.
    const safe = /^[=+\-@]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? `'${s}` : s;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** øre → "1234,50" for the CSV (Danish decimal comma, no thousands separator). */
export const oreToCsv = (ore: number | null) => (ore === null ? "" : (ore / 100).toFixed(2).replace(".", ","));
