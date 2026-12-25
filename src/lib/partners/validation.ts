/**
 * Server-side validation of the partner application form. Pure functions
 * (no Next or Supabase imports) so the rules can be unit tested. The
 * database checks the same limits again.
 */

export const APPLICATION_FIELDS = [
  "legalName",
  "displayName",
  "cvr",
  "contactName",
  "email",
  "phone",
  "website",
  "description",
  "street",
  "postcode",
  "city",
] as const;
export type ApplicationField = (typeof APPLICATION_FIELDS)[number];

export type ApplicationErrorKey =
  | "required"
  | "tooLong"
  | "cvrInvalid"
  | "emailInvalid"
  | "phoneInvalid"
  | "websiteInvalid"
  | "postcodeInvalid"
  | "servicesRequired"
  | "tradesRequired";

export type ApplicationValues = Record<ApplicationField, string> & {
  offersDropoff: boolean;
  offersPickup: boolean;
  offersHomeVisit: boolean;
  /** Repairs from the catalogue (slugs) and how far the professional drives. */
  trades: string[];
  radiusKm: number;
};

export type ApplicationErrors = Partial<
  Record<ApplicationField | "services" | "trades", ApplicationErrorKey>
>;

const MAX: Record<ApplicationField, number> = {
  legalName: 200,
  displayName: 120,
  cvr: 8,
  contactName: 120,
  email: 254,
  phone: 32,
  website: 300,
  description: 2000,
  street: 200,
  postcode: 4,
  city: 100,
};
const REQUIRED: ApplicationField[] = [
  "legalName",
  "displayName",
  "cvr",
  "contactName",
  "email",
  "street",
  "postcode",
  "city",
];

const clean = (v: unknown) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim() : "";

/** Reads and normalises the form values. */
export function readApplication(get: (name: string) => unknown, trades: readonly unknown[] = [], radii: readonly number[] = []): ApplicationValues {
  const v = Object.fromEntries(APPLICATION_FIELDS.map((f) => [f, clean(get(f))])) as Record<
    ApplicationField,
    string
  >;
  v.cvr = v.cvr.replace(/[\s-]/g, "");
  v.postcode = v.postcode.replace(/\s/g, "");
  v.email = v.email.toLowerCase();
  v.phone = v.phone.replace(/\s+/g, " ");
  if (v.website && !/^https?:\/\//i.test(v.website)) v.website = `https://${v.website}`;
  return {
    ...v,
    offersDropoff: get("offersDropoff") === "on",
    offersPickup: get("offersPickup") === "on",
    offersHomeVisit: get("offersHomeVisit") === "on",
    trades: [...new Set(trades.filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,60}$/.test(s)))].slice(0, 500),
    radiusKm: radii.find((r) => String(r) === get("radiusKm")) ?? 0,
  };
}

export function validateApplication(v: ApplicationValues): ApplicationErrors {
  const errors: ApplicationErrors = {};
  for (const f of REQUIRED) if (!v[f]) errors[f] = "required";
  for (const f of APPLICATION_FIELDS) {
    if (!errors[f] && v[f].length > MAX[f] && f !== "cvr" && f !== "postcode") errors[f] = "tooLong";
  }
  if (!errors.cvr && !/^\d{8}$/.test(v.cvr)) errors.cvr = "cvrInvalid";
  if (!errors.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) errors.email = "emailInvalid";
  if (!errors.phone && v.phone && !/^\+?[\d ()-]{6,32}$/.test(v.phone)) errors.phone = "phoneInvalid";
  if (!errors.website && v.website) {
    try {
      const u = new URL(v.website);
      if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) errors.website = "websiteInvalid";
    } catch {
      errors.website = "websiteInvalid";
    }
  }
  if (!errors.postcode && !/^\d{4}$/.test(v.postcode)) errors.postcode = "postcodeInvalid";
  if (!v.offersDropoff && !v.offersPickup && !v.offersHomeVisit) errors.services = "servicesRequired";
  if (!v.trades.length) errors.trades = "tradesRequired";
  return errors;
}
