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
export async function geocode(input: string): Promise<GeocodeResult> {
  "use cache";
  cacheLife("days");
  // Normalise so "2200  københavn" and "2200 København" share a cache entry.
  const q = input.toLocaleLowerCase("da").replace(/\s+/g, " ");
  const unavailable = (): GeocodeResult => {
    cacheLife("seconds");
    return { status: "unavailable" };
  };
  // GEOCODER_URL lets local tests point at a stand-in provider.
  const url = new URL(process.env.GEOCODER_URL || SITE.geocoder.url);
  url.search = new URLSearchParams({
    q,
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
  const label = typeof hit.display_name === "string" ? hit.display_name : q;
  return { status: "ok", lat, lng, label: label.slice(0, 200) };
}
