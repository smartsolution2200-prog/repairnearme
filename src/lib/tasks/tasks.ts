/**
 * Repair task board: shared rules for the customer form, shop offers and the
 * pages. Pure functions (no Next or Supabase imports) so they can be unit tested.
 * The database checks the same limits again (migration 20261216090000_repair_tasks).
 */

/** A price typed in kroner, read with parsePriceKr (src/lib/partners/services.ts). */
export type ParsedPrice = { ok: true; ore: number | null } | { ok: false };

export const TASK_STATUSES = ["pending_review", "open", "rejected", "assigned", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const OFFER_STATUSES = ["pending", "accepted", "declined", "withdrawn"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const TASK_BADGE: Record<TaskStatus | "expired", string> = {
  pending_review: "badge-warning",
  open: "badge-info",
  rejected: "badge-neutral",
  assigned: "badge-success",
  cancelled: "badge-neutral",
  expired: "badge-neutral",
};

/** Photos: up to 3 images of at most 10 MB each (the storage bucket has the same limits). */
export const TASK_PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export const TASK_PHOTO_MAX = 10 * 1024 * 1024;
export const TASK_PHOTOS = 3;

export type TaskValues = { category: string; brand: string; deviceModel: string; description: string; budget: string; postcode: string };
export type TaskErrors = Partial<Record<keyof TaskValues, "required" | "tooShort" | "tooLong" | "invalid">>;

export function readTask(form: { get(name: string): unknown }): TaskValues {
  const s = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string).trim() : "");
  return { category: s("category"), brand: s("brand"), deviceModel: s("deviceModel"), description: s("description"), budget: s("budget"), postcode: s("postcode") };
}

/** Checks the task form; returns the errors and the budget in øre (null when left empty). */
export function validateTask(v: TaskValues, budget: ParsedPrice, categories: string[], brands: string[]): { errors: TaskErrors; budgetOre: number | null } {
  const errors: TaskErrors = {};
  if (!v.category) errors.category = "required";
  else if (!categories.includes(v.category)) errors.category = "invalid";
  if (v.brand && !brands.includes(v.brand)) errors.brand = "invalid";
  if (!v.deviceModel) errors.deviceModel = "required";
  else if (v.deviceModel.length < 2) errors.deviceModel = "tooShort";
  else if (v.deviceModel.length > 100) errors.deviceModel = "tooLong";
  if (!v.description) errors.description = "required";
  else if (v.description.length < 20) errors.description = "tooShort";
  else if (v.description.length > 2000) errors.description = "tooLong";
  if (v.postcode && !/^\d{4}$/.test(v.postcode)) errors.postcode = "invalid";
  let budgetOre: number | null = null;
  if (!budget.ok || (budget.ore !== null && budget.ore < 100)) errors.budget = "invalid";
  else budgetOre = budget.ore;
  return { errors, budgetOre };
}

/** Reads a shop's offer: "accept" takes the customer's budget, otherwise the typed price. */
export function readOfferAmount(choice: string, p: ParsedPrice, budgetOre: number | null): number | null {
  if (choice === "accept") return budgetOre !== null && budgetOre >= 100 ? budgetOre : null;
  return p.ok && p.ore !== null && p.ore >= 100 ? p.ore : null;
}

/** The status a person sees: an open task past its end date shows as expired. */
export function shownTaskStatus(status: TaskStatus, openUntil: string | null, now: Date): TaskStatus | "expired" {
  return status === "open" && openUntil !== null && new Date(openUntil) <= now ? "expired" : status;
}

/** The file's first bytes match its claimed image type (not only its name). */
export function looksLikeImage(b: Uint8Array, type: string): boolean {
  const at = (i: number) => b[i] ?? -1;
  if (type === "image/jpeg") return at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff;
  if (type === "image/png") return at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47;
  if (type === "image/webp") return at(0) === 0x52 && at(1) === 0x49 && at(8) === 0x57 && at(9) === 0x45;
  return false;
}
