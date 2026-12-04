/**
 * Parses and validates the /find-repair query string. Pure functions only
 * (no Next or Supabase imports), so the rules can be unit tested. Anything
 * invalid is dropped, never passed on to the geocoder or the database.
 */

export const SERVICE_FILTERS = ["dropoff", "pickup", "homeVisit"] as const;
export type ServiceFilter = (typeof SERVICE_FILTERS)[number];

export type SearchParams = {
  /** Free-text address or postcode, trimmed, at most 200 characters. */
  q: string | null;
  /** Coordinates from "use my location" (inside Denmark only). */
  point: { lat: number; lng: number } | null;
  radiusKm: number;
  services: ServiceFilter[];
  category: string | null;
  brand: string | null;
  /** Device model as typed or picked ("iPhone 11"), trimmed, at most 80 characters. */
  device: string | null;
};

type Raw = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Rough bounding box of Denmark incl. Bornholm (not Greenland or the Faroes).
const DK = { minLat: 54.4, maxLat: 57.9, minLng: 7.8, maxLng: 15.3 };

/** Whether a point falls inside Denmark's bounding box. */
export function isInDenmark(lat: number, lng: number): boolean {
  return lat >= DK.minLat && lat <= DK.maxLat && lng >= DK.minLng && lng <= DK.maxLng;
}

function num(v: string | undefined): number | null {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const slug = (v: string | undefined) =>
  v && v.length <= 60 && SLUG.test(v) ? v : null;

export function parseSearchParams(raw: Raw, radii: readonly number[]): SearchParams {
  // Strip control characters, trim and cap the length.
  const clean = (v: string | string[] | undefined) => (first(v) ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  const qRaw = clean(raw.q);
  const q = qRaw.length >= 2 ? qRaw.slice(0, 200) : null;

  const lat = num(first(raw.lat));
  const lng = num(first(raw.lng));
  // Round to ~1 m; more precision adds nothing and only identifies people.
  const point =
    lat !== null && lng !== null && isInDenmark(lat, lng)
      ? { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 }
      : null;

  const r = num(first(raw.radius));
  const radiusKm = r !== null && radii.includes(r) ? r : radii[0];

  const svc = raw.service;
  const list = Array.isArray(svc) ? svc : svc ? [svc] : [];
  const services = [...new Set(list)].filter((s): s is ServiceFilter =>
    (SERVICE_FILTERS as readonly string[]).includes(s),
  );

  return {
    q,
    point,
    radiusKm,
    services,
    category: slug(first(raw.category)),
    brand: slug(first(raw.brand)),
    device: clean(raw.device).slice(0, 80) || null,
  };
}

/** Whether a partner offers every service in the filter. */
export function matchesServices(
  p: { offersDropoff: boolean; offersPickup: boolean; offersHomeVisit: boolean },
  services: readonly ServiceFilter[],
): boolean {
  return services.every((s) =>
    s === "dropoff" ? p.offersDropoff : s === "pickup" ? p.offersPickup : p.offersHomeVisit,
  );
}
