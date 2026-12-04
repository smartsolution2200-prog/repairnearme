import "server-only";
import { cacheLife } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { SITE } from "@/lib/site";
import { createPublicClient } from "@/lib/supabase/public";
import type { Offer } from "@/lib/partners/services";

export type CatalogueItem = { slug: string; name: string };

export type PublicPartner = {
  id: string;
  name: string;
  city: string | null;
  distanceKm: number;
  offersDropoff: boolean;
  offersPickup: boolean;
  offersHomeVisit: boolean;
};

type CatalogueTable = "brands" | "service_categories" | "device_types";

async function readCatalogue(
  table: CatalogueTable,
  locale: Locale,
): Promise<CatalogueItem[] | null> {
  try {
    const { data, error } = await createPublicClient()
      .from(table)
      .select("slug, name_da, name_en")
      .eq("active", true)
      .order("sort_order");
    if (!error && data) {
      return data.map((b) => ({
        slug: b.slug as string,
        name: (locale === "da" ? b.name_da : b.name_en) as string,
      }));
    }
  } catch {
    // fall through
  }
  cacheLife("seconds"); // do not keep a failure cached for hours
  return null;
}

/** Active repair categories (spec section 11). Null when unavailable. */
export async function getCategories(locale: Locale): Promise<CatalogueItem[] | null> {
  "use cache";
  cacheLife("hours");
  return readCatalogue("service_categories", locale);
}

/**
 * Active brands from the catalogue, in the admin-defined order.
 * Returns null when the catalogue cannot be read (the section is hidden).
 */
export async function getBrands(locale: Locale): Promise<CatalogueItem[] | null> {
  "use cache";
  cacheLife("hours");
  return readCatalogue("brands", locale);
}

type PartnerRow = Record<string, unknown>;

function toPartner(p: PartnerRow): PublicPartner {
  return {
    id: p.partner_id as string,
    name: p.display_name as string,
    city: (p.city as string | null) ?? null,
    distanceKm: Number(p.distance_km),
    offersDropoff: Boolean(p.offers_dropoff),
    offersPickup: Boolean(p.offers_pickup),
    offersHomeVisit: Boolean(p.offers_home_visit),
  };
}

/**
 * Runs the public search. Called inside "use cache" functions: a failure
 * returns null and shortens the cache to seconds, so it does not stick.
 */
async function searchNear(
  lat: number,
  lng: number,
  radiusKm: number,
  limit: number,
): Promise<PublicPartner[] | null> {
  try {
    const { data, error } = await createPublicClient().rpc("search_partners_near", {
      p_lat: lat,
      p_lng: lng,
      p_radius_km: radiusKm,
      p_limit: limit,
    });
    if (!error && Array.isArray(data)) return (data as PartnerRow[]).map(toPartner);
  } catch {
    // fall through
  }
  cacheLife("seconds");
  return null;
}

/**
 * Approved partners near the launch city, via the public search function
 * (approved partners and public-safe fields only). Returns null on error.
 */
export async function getFeaturedPartners(): Promise<PublicPartner[] | null> {
  "use cache";
  cacheLife("minutes");
  return searchNear(
    SITE.launchCity.lat,
    SITE.launchCity.lng,
    SITE.featuredRadiusKm,
    SITE.featuredLimit,
  );
}

/** Approved partners within the radius, nearest first. Null on error. */
export async function searchPartners(
  lat: number,
  lng: number,
  radiusKm: number,
): Promise<PublicPartner[] | null> {
  "use cache";
  cacheLife("minutes");
  return searchNear(lat, lng, radiusKm, SITE.searchLimit);
}

/**
 * What approved partners offer (repair categories, brands, starting prices
 * in øre), keyed by partner id. Public-safe summary from partner_offers().
 * Null on error.
 */
export async function getOffers(
  partnerIds: string[],
): Promise<Map<string, Offer> | null> {
  "use cache";
  cacheLife("minutes");
  if (!partnerIds.length) return new Map();
  try {
    const { data, error } = await createPublicClient().rpc("partner_offers", {
      p_partner_ids: partnerIds.slice(0, 100),
    });
    if (!error && Array.isArray(data)) {
      return new Map(
        (data as Record<string, unknown>[]).map((r) => [
          r.partner_id as string,
          {
            categories: (r.category_slugs as string[] | null) ?? [],
            brands: (r.brand_slugs as string[] | null) ?? [],
            prices: (r.prices as Record<string, number> | null) ?? {},
          },
        ]),
      );
    }
  } catch {
    // fall through
  }
  cacheLife("seconds");
  return null;
}
