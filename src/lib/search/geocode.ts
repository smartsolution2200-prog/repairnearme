import "server-only";
import { cacheLife } from "next/cache";
import { SITE } from "@/lib/site";
import { isInDenmark } from "./params";

export type GeocodeResult =
  | { status: "ok"; lat: number; lng: number; label: string }
  | { status: "not_found" }
  | { status: "unavailable" };

/**
 * Looks up an address or postcode in Denmark (server-side only).
 * Successful lookups and "not found" are cached for a day, so the same
 * text never hits the provider twice. Provider errors are cached for
 * seconds only, so a short outage does not stick.
 *
 * Provider: OpenStreetMap Nominatim (free, no key; low volume only, max
 * 1 request/second). Swap the URL in src/lib/site.ts for a paid provider
 * before launch traffic.
 */
export function geocode(input: string): Promise<GeocodeResult> {
  // Normalise so "2200  københavn" and "2200 København" share a cache entry.
  return lookup(input.toLocaleLowerCase("da").replace(/\s+/g, " "));
}

async function lookup(q: string): Promise<GeocodeResult> {
  "use cache";
  cacheLife("days");
  const unavailable = (): GeocodeResult => {
    cacheLife("seconds");
    return { status: "unavailable" };
  };
  // GEOCODER_URL lets local tests point at a stand-in provider.
  const url = new URL(process.env.GEOCODER_URL || SITE.geocoder.url);
  // A Danish postcode ("2200" or "2200 København N") is looked up as a
  // postcode area; anything else as an address (not shops or other places).
  const postcode = /^(\d{4})(\s|$)/.exec(q)?.[1];
  url.search = new URLSearchParams({
    ...(postcode ? { postalcode: postcode } : { q, layer: "address" }),
    countrycodes: SITE.geocoder.countryCode,
    format: "jsonv2",
    limit: "1",
    addressdetails: "0",
  }).toString();

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": SITE.geocoder.userAgent, "Accept-Language": "da,en" },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return unavailable();
  }
  if (!res.ok) return unavailable();

  const data: unknown = await res.json().catch(() => null);
  const hit = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  const lat = Number(hit?.lat);
  const lng = Number(hit?.lon);
  if (!hit || !Number.isFinite(lat) || !Number.isFinite(lng) || !isInDenmark(lat, lng)) {
    return { status: "not_found" };
  }
  return { status: "ok", lat, lng, label: shortLabel(hit.display_name, q) };
}

/** "Nørrebrogade 1, Nørrebro, København, Københavns Kommune, ..." -> first 3 parts. */
export function shortLabel(displayName: unknown, fallback: string): string {
  if (typeof displayName !== "string" || !displayName.trim()) return fallback.slice(0, 200);
  const parts = [...new Set(displayName.split(",").map((x) => x.trim()).filter(Boolean))];
  // Nominatim puts the house number first ("20, Nørrebrogade"): use Danish order.
  if (parts.length > 1 && /^\d{1,3}[a-zA-Z]?$/.test(parts[0])) {
    parts.splice(0, 2, `${parts[1]} ${parts[0]}`);
  }
  return parts.slice(0, 3).join(", ").slice(0, 200);
}
