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

export function canCustomerCancel(status: JobStatus): boolean {
  return status === "requested" || status === "accepted";
}

export function isOpen(status: JobStatus): boolean {
  return !["rejected", "cancelled", "completed"].includes(status);
}

export type BookingField =
  | "category" | "brand" | "deviceModel" | "problem" | "serviceType" | "preferredTime"
  | "contactName" | "contactPhone" | "street" | "postcode" | "city";
export type BookingErrorKey = "required" | "tooLong" | "tooShort" | "phoneInvalid" | "postcodeInvalid" | "timeInvalid" | "timePast";
export type BookingErrors = Partial<Record<BookingField, BookingErrorKey>>;
export type BookingValues = Record<BookingField, string>;

const FIELDS: BookingField[] = [
  "category", "brand", "deviceModel", "problem", "serviceType", "preferredTime",
  "contactName", "contactPhone", "street", "postcode", "city",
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
