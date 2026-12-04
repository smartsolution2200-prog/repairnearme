/**
 * Validation for the partner business settings forms. Pure functions (no
 * Next or Supabase imports) so the rules can be unit tested. The database
 * checks the same limits again.
 */

export const PROFILE_FIELDS = ["displayName", "email", "phone", "website", "description"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export const ADDRESS_FIELDS = ["street", "postcode", "city"] as const;
export type AddressField = (typeof ADDRESS_FIELDS)[number];

export type SettingsErrorKey =
  | "required"
  | "tooLong"
  | "emailInvalid"
  | "phoneInvalid"
  | "websiteInvalid"
  | "postcodeInvalid"
  | "servicesRequired"
  | "radiusInvalid";

export type ProfileValues = Record<ProfileField, string> & {
  offersDropoff: boolean;
  offersPickup: boolean;
  offersHomeVisit: boolean;
};
export type ProfileErrors = Partial<Record<ProfileField | "services", SettingsErrorKey>>;

export type AddressValues = Record<AddressField, string> & { radiusKm: number | null };
export type AddressErrors = Partial<Record<AddressField | "radiusKm", SettingsErrorKey>>;

type Get = (name: string) => unknown;

const clean = (v: unknown) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim() : "";

const PROFILE_MAX: Record<ProfileField, number> = {
  displayName: 120,
  email: 254,
  phone: 32,
  website: 300,
  description: 2000,
};

export function readProfile(get: Get): ProfileValues {
  const v = Object.fromEntries(PROFILE_FIELDS.map((f) => [f, clean(get(f))])) as Record<
    ProfileField,
    string
  >;
  v.email = v.email.toLowerCase();
  v.phone = v.phone.replace(/\s+/g, " ");
  if (v.website && !/^https?:\/\//i.test(v.website)) v.website = `https://${v.website}`;
  return {
    ...v,
    offersDropoff: get("offersDropoff") === "on",
    offersPickup: get("offersPickup") === "on",
    offersHomeVisit: get("offersHomeVisit") === "on",
  };
}

export function validateProfile(v: ProfileValues): ProfileErrors {
  const e: ProfileErrors = {};
  if (!v.displayName) e.displayName = "required";
  if (!v.email) e.email = "required";
  for (const f of PROFILE_FIELDS) if (!e[f] && v[f].length > PROFILE_MAX[f]) e[f] = "tooLong";
  if (!e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) e.email = "emailInvalid";
  if (!e.phone && v.phone && !/^\+?[\d ()-]{6,32}$/.test(v.phone)) e.phone = "phoneInvalid";
  if (!e.website && v.website) {
    try {
      const u = new URL(v.website);
      if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) e.website = "websiteInvalid";
    } catch {
      e.website = "websiteInvalid";
    }
  }
  if (!v.offersDropoff && !v.offersPickup && !v.offersHomeVisit) e.services = "servicesRequired";
  return e;
}

export function readAddress(get: Get): AddressValues {
  const r = Number(clean(get("radiusKm")));
  return {
    street: clean(get("street")),
    postcode: clean(get("postcode")).replace(/\s/g, ""),
    city: clean(get("city")),
    radiusKm: Number.isFinite(r) && r > 0 ? r : null,
  };
}

export function validateAddress(v: AddressValues, radii: readonly number[]): AddressErrors {
  const e: AddressErrors = {};
  if (!v.street) e.street = "required";
  else if (v.street.length > 200) e.street = "tooLong";
  if (!v.city) e.city = "required";
  else if (v.city.length > 100) e.city = "tooLong";
  if (!v.postcode) e.postcode = "required";
  else if (!/^\d{4}$/.test(v.postcode)) e.postcode = "postcodeInvalid";
  if (v.radiusKm === null || !radii.includes(v.radiusKm)) e.radiusKm = "radiusInvalid";
  return e;
}

/** ISO weekdays: 1 = Monday ... 7 = Sunday. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type DayHours = { weekday: number; closed: boolean; opensAt: string | null; closesAt: string | null };
export type HoursErrorKey = "timeInvalid" | "closesBeforeOpens";
export type HoursErrors = Partial<Record<number, HoursErrorKey>>;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Reads the seven days from fields closed-N, opens-N, closes-N (N = 1..7). */
export function readHours(get: Get): DayHours[] {
  return WEEKDAYS.map((d) => {
    const closed = get(`closed-${d}`) === "on";
    // <input type="time"> may send seconds ("09:00:00"); keep HH:MM.
    const t = (name: string) => clean(get(`${name}-${d}`)).slice(0, 5) || null;
    return { weekday: d, closed, opensAt: closed ? null : t("opens"), closesAt: closed ? null : t("closes") };
  });
}

export function validateHours(days: DayHours[]): HoursErrors {
  const e: HoursErrors = {};
  for (const d of days) {
    if (d.closed) continue;
    if (!d.opensAt || !d.closesAt || !TIME.test(d.opensAt) || !TIME.test(d.closesAt)) {
      e[d.weekday] = "timeInvalid";
    } else if (d.closesAt <= d.opensAt) {
      e[d.weekday] = "closesBeforeOpens";
    }
  }
  return e;
}

/** Point as EWKT text, which PostGIS accepts for geography columns. */
export function toEwkt(lat: number, lng: number): string {
  return `SRID=4326;POINT(${lng} ${lat})`;
}
