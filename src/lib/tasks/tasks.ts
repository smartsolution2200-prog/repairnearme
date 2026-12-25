/**
 * Repair task board: shared rules for the customer form, shop offers and the
 * pages. Pure functions (no Next or Supabase imports) so they can be unit tested.
 * The database checks the same limits again (migrations
 * 20261216090000_repair_tasks and 20270104090000_all_repair_categories).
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

/** Pictures and short videos: the storage bucket and set_repair_task_photos have the same limits. */
export const TASK_PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export const TASK_VIDEO_TYPES = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" } as const;
export const TASK_MEDIA_TYPES = { ...TASK_PHOTO_TYPES, ...TASK_VIDEO_TYPES } as const;
export type TaskMediaType = keyof typeof TASK_MEDIA_TYPES;
export const TASK_PHOTO_MAX = 10 * 1024 * 1024;
export const TASK_VIDEO_MAX = 20 * 1024 * 1024;
/** All files together: the site accepts 32 MB per form. */
export const TASK_TOTAL_MAX = 30 * 1024 * 1024;
export const TASK_PHOTOS = 15;
export const TASK_VIDEOS = 2;

export const isVideoPath = (path: string) => /\.(mp4|webm|mov)$/.test(path);

export type MediaProblem = "photos" | "videos" | "tooLarge" | "fileType";
/** Checks the number, types and sizes of the chosen files; used by the form and again on the server. */
export function mediaProblem(files: readonly { type: string; size: number }[]): MediaProblem | null {
  if (files.some((f) => !(f.type in TASK_MEDIA_TYPES))) return "fileType";
  const videos = files.filter((f) => f.type in TASK_VIDEO_TYPES);
  const photos = files.filter((f) => f.type in TASK_PHOTO_TYPES);
  if (photos.length > TASK_PHOTOS) return "photos";
  if (videos.length > TASK_VIDEOS) return "videos";
  if (photos.some((f) => f.size > TASK_PHOTO_MAX) || videos.some((f) => f.size > TASK_VIDEO_MAX)) return "tooLarge";
  return files.reduce((n, f) => n + f.size, 0) > TASK_TOTAL_MAX ? "tooLarge" : null;
}

// ---------------------------------------------------------------------------
// The request form: which questions each kind of category asks.
// ---------------------------------------------------------------------------
export const FORM_KINDS = ["device", "vehicle", "appliance", "property", "item"] as const;
export type FormKind = (typeof FORM_KINDS)[number];
export type DetailField = { key: string; required?: boolean; numeric?: boolean; options?: readonly string[] };

/** Same keys as private.clean_task_details in the database. Labels: Tasks.details / Tasks.options. */
export const DETAIL_FIELDS: Record<FormKind, readonly DetailField[]> = {
  device: [
    { key: "damage", options: ["drop", "water", "wear", "power", "unknown"] },
    { key: "age" },
  ],
  vehicle: [
    { key: "make", required: true },
    { key: "model", required: true },
    { key: "year", required: true, numeric: true },
    { key: "fuel", options: ["petrol", "diesel", "electric", "hybrid"] },
    { key: "mileage", numeric: true },
  ],
  appliance: [
    { key: "applianceType" },
    { key: "brand", required: true },
    { key: "model" },
    { key: "age" },
  ],
  property: [
    { key: "propertyType", required: true, options: ["house", "apartment", "holiday", "business", "outdoor"] },
    { key: "floor" },
    { key: "size" },
  ],
  item: [
    { key: "itemType", required: true },
    { key: "brand" },
    { key: "material" },
  ],
};

export const SERVICE_TYPES = ["home_visit", "dropoff", "pickup"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];
/** Where the work is normally done; the customer can change it. */
export const DEFAULT_SERVICE_TYPE: Record<FormKind, ServiceType> = {
  device: "dropoff", vehicle: "dropoff", appliance: "home_visit", property: "home_visit", item: "dropoff",
};
export const URGENCIES = ["urgent", "week", "flexible"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const BUDGET_TYPES = ["open", "fixed", "range"] as const;
export type BudgetType = (typeof BUDGET_TYPES)[number];

export type TaskValues = {
  category: string; brand: string; title: string; description: string;
  budgetType: string; budget: string; budgetMax: string;
  postcode: string; city: string; urgency: string; preferredDate: string;
  serviceTypes: string[]; details: Record<string, string>;
};
export type TaskField = "category" | "brand" | "title" | "description" | "budget" | "budgetMax" | "postcode" | "city" | "preferredDate" | "serviceTypes" | `details.${string}`;
export type TaskErrors = Partial<Record<TaskField, "required" | "tooShort" | "tooLong" | "invalid">>;

/** The form asks for a short title only where the details don't already name the thing. */
export const asksTitle = (kind: FormKind) => kind === "device" || kind === "property";

export function readTask(form: { get(name: string): unknown; getAll(name: string): unknown[] }, kind: FormKind): TaskValues {
  const s = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string).trim() : "");
  const details: Record<string, string> = {};
  for (const f of DETAIL_FIELDS[kind]) if (s(`d-${f.key}`)) details[f.key] = s(`d-${f.key}`);
  // Vehicles, appliances and things are named by their details: "VW Golf 2017".
  const title = asksTitle(kind) ? s("title")
    : kind === "vehicle" ? [details.make, details.model, details.year].filter(Boolean).join(" ")
    : kind === "appliance" ? [details.brand, details.model || details.applianceType].filter(Boolean).join(" ")
    : [details.itemType, details.brand].filter(Boolean).join(" ");
  return {
    category: s("category"), brand: kind === "device" ? s("brand") : "", title, description: s("description"),
    budgetType: s("budgetType") || "open", budget: s("budget"), budgetMax: s("budgetMax"),
    postcode: s("postcode"), city: s("city"), urgency: s("urgency") || "flexible", preferredDate: s("preferredDate"),
    serviceTypes: form.getAll("serviceTypes").filter((v): v is ServiceType => (SERVICE_TYPES as readonly unknown[]).includes(v)),
    details,
  };
}

/**
 * Checks the request form. Returns the errors and the budget in øre (null when
 * open to offers). `today` is a date like "2026-12-25" in Danish time.
 */
export function validateTask(
  v: TaskValues, kind: FormKind, budget: ParsedPrice, budgetMax: ParsedPrice, categories: string[], brands: string[], today: string,
): { errors: TaskErrors; budgetOre: number | null; budgetMaxOre: number | null } {
  const errors: TaskErrors = {};
  if (!v.category) errors.category = "required";
  else if (!categories.includes(v.category)) errors.category = "invalid";
  if (v.brand && !brands.includes(v.brand)) errors.brand = "invalid";
  for (const f of DETAIL_FIELDS[kind]) {
    const value = v.details[f.key] ?? "";
    if (!value) {
      if (f.required) errors[`details.${f.key}`] = "required";
    } else if (value.length > 100) errors[`details.${f.key}`] = "tooLong";
    else if (f.options && !f.options.includes(value)) errors[`details.${f.key}`] = "invalid";
    else if (f.key === "year" && !(/^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= Number(today.slice(0, 4)) + 1)) errors["details.year"] = "invalid";
    else if (f.numeric && !/^\d{1,7}$/.test(value.replace(/[.\s]/g, ""))) errors[`details.${f.key}`] = "invalid";
  }
  if (asksTitle(kind)) {
    if (!v.title) errors.title = "required";
    else if (v.title.length < 2) errors.title = "tooShort";
    else if (v.title.length > 100) errors.title = "tooLong";
  }
  if (!v.description) errors.description = "required";
  else if (v.description.length < 20) errors.description = "tooShort";
  else if (v.description.length > 2000) errors.description = "tooLong";
  if (!v.postcode) errors.postcode = "required";
  else if (!/^\d{4}$/.test(v.postcode)) errors.postcode = "invalid";
  if (!v.city) errors.city = "required";
  else if (v.city.length > 100) errors.city = "tooLong";
  if (v.preferredDate && !(/^\d{4}-\d{2}-\d{2}$/.test(v.preferredDate) && !Number.isNaN(Date.parse(v.preferredDate)) && v.preferredDate >= today)) errors.preferredDate = "invalid";
  if (!v.serviceTypes.length) errors.serviceTypes = "required";

  const amount = (p: ParsedPrice) => (p.ok && p.ore !== null && p.ore >= 100 ? p.ore : null);
  let budgetOre: number | null = null;
  let budgetMaxOre: number | null = null;
  if (v.budgetType === "fixed" || v.budgetType === "range") {
    budgetOre = amount(budget);
    if (budgetOre === null) errors.budget = "invalid";
  }
  if (v.budgetType === "range") {
    budgetMaxOre = amount(budgetMax);
    if (budgetMaxOre === null || (budgetOre !== null && budgetMaxOre <= budgetOre)) errors.budgetMax = "invalid";
  }
  return { errors, budgetOre, budgetMaxOre };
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

/** The file's first bytes match its claimed type (not only its name). */
export function looksLikeTaskMedia(b: Uint8Array, type: string): boolean {
  const at = (i: number) => b[i] ?? -1;
  if (type === "image/jpeg") return at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff;
  if (type === "image/png") return at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47;
  if (type === "image/webp") return at(0) === 0x52 && at(1) === 0x49 && at(8) === 0x57 && at(9) === 0x45;
  if (type === "video/mp4" || type === "video/quicktime") return at(4) === 0x66 && at(5) === 0x74 && at(6) === 0x79 && at(7) === 0x70;
  if (type === "video/webm") return at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3;
  return false;
}

/** Pictures only (also used for the pictures of spare parts returns). */
export const looksLikeImage = (b: Uint8Array, type: string): boolean => type in TASK_PHOTO_TYPES && looksLikeTaskMedia(b, type);
