/**
 * Repair job statuses and booking form rules. Pure functions (no Next or
 * Supabase imports) so they can be unit tested. The database applies the same
 * rules again (private.repair_job_next and create_repair_request).
 */

export const SERVICE_TYPES = ["dropoff", "pickup", "home_visit"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const JOB_STATUSES = [
  "requested", "accepted", "rejected", "cancelled",
  "technician_on_the_way", "device_received", "in_repair", "repair_completed",
  "ready_for_collection", "out_for_delivery", "completed",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** The steps a partner may take next (mirrors private.repair_job_next). */
export function nextStatuses(status: JobStatus, type: ServiceType): JobStatus[] {
  switch (status) {
    case "requested":
      return ["accepted", "rejected"];
    case "accepted":
      return type === "home_visit" ? ["technician_on_the_way"] : ["device_received"];
    case "technician_on_the_way":
    case "device_received":
      return ["in_repair"];
    case "in_repair":
      return ["repair_completed"];
    case "repair_completed":
      return type === "dropoff" ? ["ready_for_collection"] : type === "pickup" ? ["out_for_delivery"] : ["completed"];
    case "ready_for_collection":
    case "out_for_delivery":
      return ["completed"];
    default:
      return [];
  }
}

/** The tracker steps for a service type, in order (spec section 5). */
export function trackerSteps(type: ServiceType): JobStatus[] {
  const middle: JobStatus[] =
    type === "home_visit" ? ["technician_on_the_way"] : ["device_received"];
  const end: JobStatus[] =
    type === "dropoff" ? ["ready_for_collection"] : type === "pickup" ? ["out_for_delivery"] : [];
  return ["requested", "accepted", ...middle, "in_repair", "repair_completed", ...end, "completed"];
}

export type QuoteStatus = "pending" | "approved" | "declined" | "withdrawn";

/** Statuses in which the shop can send a price (mirrors send_repair_quote). */
export function canSendQuote(status: JobStatus): boolean {
  return status === "device_received" || status === "technician_on_the_way";
}

/** The step that hands the device back without a repair. */
export function returnStep(type: ServiceType): JobStatus {
  return type === "dropoff" ? "ready_for_collection" : type === "pickup" ? "out_for_delivery" : "completed";
}

/**
 * Whether the repair may start, given the booking's listed "from" price and
 * the status of the latest price sent (withdrawn ones ignored). Mirrors
 * set_repair_job_status: "ok", "needsQuote" (price on quote, none sent yet),
 * "waiting" (customer has not answered) or "declined".
 */
export function repairGate(
  quotedPriceOre: number | null,
  latestQuote: QuoteStatus | null,
): "ok" | "needsQuote" | "waiting" | "declined" {
  if (latestQuote === "approved") return "ok";
  if (latestQuote === "pending") return "waiting";
  if (latestQuote === "declined") return "declined";
  return quotedPriceOre != null ? "ok" : "needsQuote";
}

/** The steps a shop member may take now, with the price rules applied. */
export function partnerNext(
  status: JobStatus,
  type: ServiceType,
  quotedPriceOre: number | null,
  latestQuote: QuoteStatus | null,
): JobStatus[] {
  const next = nextStatuses(status, type);
  if (!canSendQuote(status)) return next;
  const gate = repairGate(quotedPriceOre, latestQuote);
  if (gate === "declined") return [returnStep(type)];
  return gate === "ok" ? next : [];
}

/** The latest price that is not withdrawn, from a list in any order. */
export function latestQuote<T extends { id: number; status: QuoteStatus }>(quotes: T[]): T | null {
  return quotes.filter((q) => q.status !== "withdrawn").sort((a, b) => b.id - a.id)[0] ?? null;
}

export function canCustomerCancel(status: JobStatus): boolean {
  return status === "requested" || status === "accepted";
}

export function isOpen(status: JobStatus): boolean {
  return !["rejected", "cancelled", "completed"].includes(status);
}

export type BookingField =
  | "category" | "brand" | "deviceModel" | "problem" | "serviceType" | "preferredTime"
  | "contactName" | "contactPhone" | "street" | "postcode" | "city" | "modelSlug" | "variant";
export type BookingErrorKey =
  | "required" | "tooLong" | "tooShort" | "phoneInvalid" | "postcodeInvalid" | "timeInvalid" | "timePast" | "noModelPrice";
export type BookingErrors = Partial<Record<BookingField, BookingErrorKey>>;
export type BookingValues = Record<BookingField, string>;

const FIELDS: BookingField[] = [
  "category", "brand", "deviceModel", "problem", "serviceType", "preferredTime",
  "contactName", "contactPhone", "street", "postcode", "city", "modelSlug", "variant",
];

export function readBooking(get: (k: string) => unknown): BookingValues {
  const v = {} as BookingValues;
  for (const f of FIELDS) v[f] = String(get(f) ?? "").trim();
  return v;
}

/**
 * Checks the booking form. `offered` lists what the shop offers; `now` is
 * passed in so tests are stable. preferredTime is a datetime-local value in
 * Copenhagen time ("2026-12-05T10:30"); `toInstant` turns it into a Date.
 */
export function validateBooking(
  v: BookingValues,
  offered: { categories: string[]; brands: string[]; serviceTypes: ServiceType[] },
  now: Date,
  toInstant: (local: string) => Date | null,
): BookingErrors {
  const e: BookingErrors = {};
  if (!offered.categories.includes(v.category)) e.category = "required";
  if (v.brand && !offered.brands.includes(v.brand)) e.brand = "required";
  if (v.deviceModel.length > 100) e.deviceModel = "tooLong";
  if (v.problem.length < 10) e.problem = v.problem ? "tooShort" : "required";
  else if (v.problem.length > 2000) e.problem = "tooLong";
  if (!offered.serviceTypes.includes(v.serviceType as ServiceType)) e.serviceType = "required";
  if (v.preferredTime) {
    const at = toInstant(v.preferredTime);
    if (!at) e.preferredTime = "timeInvalid";
    else if (at.getTime() < now.getTime()) e.preferredTime = "timePast";
  }
  if (!v.contactName) e.contactName = "required";
  else if (v.contactName.length > 200) e.contactName = "tooLong";
  const digits = v.contactPhone.replace(/\D/g, "");
  if (!v.contactPhone) e.contactPhone = "required";
  else if (!/^[+\d\s()-]+$/.test(v.contactPhone) || digits.length < 8 || v.contactPhone.length > 32) {
    e.contactPhone = "phoneInvalid";
  }
  if (v.serviceType === "pickup" || v.serviceType === "home_visit") {
    if (!v.street) e.street = "required";
    else if (v.street.length > 200) e.street = "tooLong";
    if (!v.postcode) e.postcode = "required";
    else if (!/^\d{4}$/.test(v.postcode)) e.postcode = "postcodeInvalid";
    if (!v.city) e.city = "required";
    else if (v.city.length > 100) e.city = "tooLong";
  }
  return e;
}

/**
 * "2026-12-05T10:30" in Europe/Copenhagen to a Date. Null when malformed.
 * Works out the offset for that date, so summer time is handled.
 */
export function copenhagenToDate(local: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Copenhagen", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  const result = new Date(guess - (shown - guess));
  return Number.isNaN(result.getTime()) ? null : result;
}

export type ShopHours = { weekday: number; closed: boolean; opensAt: string | null; closesAt: string | null };

/**
 * Whether the shop is open at a preferred time, given as a datetime-local
 * value in Copenhagen time ("2026-12-05T10:30"). "unknown" when the shop gave
 * no hours for that day or the value is malformed. A warning only: the shop
 * confirms the time.
 */
export function openAt(local: string, hours: ShopHours[]): "open" | "closed" | "outside" | "unknown" {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return "unknown";
  const js = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay(); // 0 = Sunday
  const weekday = js === 0 ? 7 : js;
  const day = hours.find((h) => h.weekday === weekday);
  if (!day) return "unknown";
  if (day.closed) return "closed";
  if (!day.opensAt || !day.closesAt) return "unknown";
  const t = `${m[4]}:${m[5]}`;
  return t >= day.opensAt.slice(0, 5) && t < day.closesAt.slice(0, 5) ? "open" : "outside";
}

/** Who has the device at a status (shown on the tracker). */
export type DeviceHolder = "customer" | "shop" | "technician" | "courier";
export function deviceHolder(status: JobStatus, type: ServiceType): DeviceHolder | null {
  switch (status) {
    case "requested":
    case "accepted":
    case "technician_on_the_way":
    case "completed":
      return "customer";
    case "device_received":
    case "in_repair":
    case "repair_completed":
      return type === "home_visit" ? "technician" : "shop";
    case "ready_for_collection":
      return "shop";
    case "out_for_delivery":
      return "courier";
    default:
      return null;
  }
}

/** Admin-set hour limits; null means no late warning for that kind of step. */
export type LateRules = { replyHours: number | null; stepHours: number | null };

/** Reads the limits from site_settings values; anything not a whole number 1..2000 is ignored. */
export function readLateRules(values: Record<string, string | undefined>): LateRules {
  const n = (v: string | undefined) => (v && /^\d{1,4}$/.test(v) && +v >= 1 && +v <= 2000 ? +v : null);
  return { replyHours: n(values.job_reply_hours), stepHours: n(values.job_step_hours) };
}

/**
 * True when an open job has waited longer than the admin limit in its current
 * step. Waiting for the customer (collection, a price to approve) never counts.
 */
export function isLate(status: JobStatus, changedAt: string, rules: LateRules, now: number, waitingOnCustomer = false): boolean {
  if (!isOpen(status) || status === "ready_for_collection" || waitingOnCustomer) return false;
  const limit = status === "requested" ? rules.replyHours : rules.stepHours;
  const at = Date.parse(changedAt);
  if (limit === null || Number.isNaN(at)) return false;
  return now - at > limit * 3_600_000;
}
