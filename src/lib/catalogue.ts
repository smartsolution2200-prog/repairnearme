import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { SITE } from "@/lib/site";
import { createPublicClient } from "@/lib/supabase/public";
import type { Offer } from "@/lib/partners/services";
import type { ModelItem, ModelPrice } from "@/lib/search/device";

/**
 * How long a failed read is kept: tried again after 30 seconds. The menu on every
 * page uses these reads, and Next.js only builds pages whose data may live for at
 * least 5 minutes, so a shorter time would stop the whole build.
 */
const FAILED = { stale: 30, revalidate: 30, expire: 300 };

export type CatalogueItem = { slug: string; name: string };
/** Cache tag for categories and brands; admin catalogue changes refresh it. */
export const CATALOGUE_TAG = "catalogue";

export type PublicPartner = {
  id: string;
  name: string;
  city: string | null;
  distanceKm: number;
  offersDropoff: boolean;
  offersPickup: boolean;
  offersHomeVisit: boolean;
  /** Map position (approximate when the shop hides its exact address). */
  lat: number | null;
  lng: number | null;
};

type CatalogueTable = "brands" | "device_types";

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
  cacheLife(FAILED); // do not keep a failure cached for hours
  return null;
}

export type FormKind = "device" | "vehicle" | "appliance" | "property" | "item";
export type SubCategory = CatalogueItem & {
  /** Part of the device booking flow and the per-model price lists. */
  deviceRepair: boolean;
  /** The "something else" choice of its main category. */
  isOther: boolean;
  /** Work that needs an authorisation in Denmark (el, vvs, kloak, koel). */
  authorisation: string | null;
  /** Extra search words, Danish and English. */
  keywords: string[];
};
export type MainCategory = CatalogueItem & { description: string; icon: string; /** Web address of the admin's own picture; null shows the icon. */ image: string | null; formKind: FormKind; keywords: string[]; subs: SubCategory[] };

/** The main categories with their active repairs, in the admin's order. Null when unavailable. */
export async function getMainCategories(locale: Locale): Promise<MainCategory[] | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
  const da = locale === "da";
  const words = (v: string | null) => (v ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  try {
    const { data, error } = await createPublicClient()
      .from("main_categories")
      .select("slug, name_da, name_en, description_da, description_en, icon, image_path, form_kind, keywords, " +
        "subs:service_categories(slug, name_da, name_en, active, sort_order, device_repair, is_other, authorisation, keywords)")
      .eq("active", true)
      .order("sort_order")
      .order("sort_order", { referencedTable: "service_categories" });
    if (!error && data) {
      type Row = Record<string, string> & { subs: (Record<string, string> & { active: boolean; device_repair: boolean; is_other: boolean })[] };
      return (data as unknown as Row[]).map((m) => ({
        slug: m.slug,
        name: da ? m.name_da : m.name_en,
        description: da ? m.description_da : m.description_en,
        icon: m.icon,
        image: m.image_path ? categoryImageUrl(m.image_path) : null,
        formKind: m.form_kind as FormKind,
        keywords: words(m.keywords),
        subs: m.subs.filter((s) => s.active).map((s) => ({
          slug: s.slug,
          name: da ? s.name_da : s.name_en,
          deviceRepair: s.device_repair,
          isOther: s.is_other,
          authorisation: s.authorisation ?? null,
          keywords: words(s.keywords),
        })),
      })).filter((m) => m.subs.length);
    }
    console.error("main categories load failed", error?.code);
  } catch {
    // fall through
  }
  cacheLife(FAILED); // do not keep a failure cached for hours
  return null;
}

/** Every active repair in every main category, as one list. */
export async function getAllCategories(locale: Locale): Promise<SubCategory[] | null> {
  return (await getMainCategories(locale))?.flatMap((m) => m.subs) ?? null;
}

/** The device repairs only (booking a device, per-model prices, electronics technicians). */
export async function getCategories(locale: Locale): Promise<CatalogueItem[] | null> {
  const all = await getAllCategories(locale);
  return all?.filter((c) => c.deviceRepair).map(({ slug, name }) => ({ slug, name })) ?? null;
}

/**
 * Active brands from the catalogue, in the admin-defined order.
 * Returns null when the catalogue cannot be read (the section is hidden).
 */
export async function getBrands(locale: Locale): Promise<CatalogueItem[] | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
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
    lat: typeof p.latitude === "number" ? p.latitude : null,
    lng: typeof p.longitude === "number" ? p.longitude : null,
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
  cacheLife(FAILED);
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
  cacheLife(FAILED);
  return null;
}

export type Rating = { average: number; count: number };

/** Average stars and number of visible reviews, keyed by partner id. Null on error. */
export async function getRatings(partnerIds: string[]): Promise<Map<string, Rating> | null> {
  "use cache";
  cacheLife("minutes");
  if (!partnerIds.length) return new Map();
  try {
    const { data, error } = await createPublicClient().rpc("partner_rating_summary", {
      p_partner_ids: partnerIds.slice(0, 100),
    });
    if (!error && Array.isArray(data)) {
      return new Map(
        (data as Record<string, unknown>[]).map((r) => [
          r.partner_id as string,
          { average: Number(r.average), count: Number(r.review_count) },
        ]),
      );
    }
  } catch {
    // fall through
  }
  cacheLife(FAILED);
  return null;
}

export type PublicReview = { rating: number; comment: string | null; createdAt: string };

/** A shop's visible reviews, newest first (no names). Null on error. */
export async function getReviews(partnerId: string): Promise<PublicReview[] | null> {
  "use cache";
  cacheLife("minutes");
  try {
    const { data, error } = await createPublicClient().rpc("partner_reviews_public", {
      p_partner_id: partnerId,
      p_limit: 20,
    });
    if (!error && Array.isArray(data)) {
      return (data as Record<string, unknown>[]).map((r) => ({
        rating: Number(r.rating),
        comment: (r.comment as string | null) ?? null,
        createdAt: r.created_at as string,
      }));
    }
  } catch {
    // fall through
  }
  cacheLife(FAILED);
  return null;
}

export type PartnerProfile = {
  id: string;
  name: string;
  description: string | null;
  offersDropoff: boolean;
  offersPickup: boolean;
  offersHomeVisit: boolean;
  /** Only set when the partner shows its exact address. */
  street: string | null;
  postcode: string | null;
  city: string | null;
  serviceRadiusKm: number | null;
  hours: { weekday: number; closed: boolean; opensAt: string | null; closesAt: string | null }[];
};

/**
 * Public profile of one approved partner (partner_public_profile()).
 * "missing" when there is no approved partner with that id, null on error.
 */
export async function getPartnerProfile(id: string): Promise<PartnerProfile | "missing" | null> {
  "use cache";
  cacheLife("minutes");
  try {
    const { data, error } = await createPublicClient().rpc("partner_public_profile", { p_partner_id: id });
    if (!error && Array.isArray(data)) {
      const r = data[0] as Record<string, unknown> | undefined;
      if (!r) return "missing";
      const hours = Array.isArray(r.opening_hours) ? (r.opening_hours as Record<string, unknown>[]) : [];
      return {
        id: r.partner_id as string,
        name: r.display_name as string,
        description: (r.description as string | null) ?? null,
        offersDropoff: !!r.offers_dropoff,
        offersPickup: !!r.offers_pickup,
        offersHomeVisit: !!r.offers_home_visit,
        street: (r.street as string | null) ?? null,
        postcode: (r.postcode as string | null) ?? null,
        city: (r.city as string | null) ?? null,
        serviceRadiusKm: r.service_radius_km == null ? null : Number(r.service_radius_km),
        hours: hours.map((h) => ({
          weekday: Number(h.weekday),
          closed: !!h.closed,
          opensAt: (h.opens_at as string | null) ?? null,
          closesAt: (h.closes_at as string | null) ?? null,
        })),
      };
    }
  } catch {
    // fall through
  }
  cacheLife(FAILED);
  return null;
}

export type CatalogueModel = ModelItem & { series: string | null; deviceType: string };

/** Active device models with their brand slug, for the model search. Null on error. */
export async function getModels(): Promise<CatalogueModel[] | null> {
  "use cache";
  cacheLife("hours");
  try {
    const { data, error } = await createPublicClient()
      .from("device_models")
      .select("id, slug, name, series, sort_order, brand:brands(slug, sort_order), type:device_types(slug)")
      .eq("active", true)
      .limit(5000);
    if (!error && data) {
      const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
      return data
        .map((m) => {
          const b = one(m.brand as unknown as { slug: string; sort_order: number } | null);
          const t = one(m.type as unknown as { slug: string } | null);
          return {
            id: m.id as string,
            slug: m.slug as string,
            name: m.name as string,
            series: (m.series as string | null) ?? null,
            brand: b?.slug ?? "",
            deviceType: t?.slug ?? "",
            order: [b?.sort_order ?? 0, (m.sort_order as number) ?? 0] as const,
          };
        })
        .filter((m) => m.brand)
        .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1])
        .map((m) => ({ id: m.id, slug: m.slug, name: m.name, series: m.series, brand: m.brand, deviceType: m.deviceType }));
    }
  } catch {
    // fall through
  }
  cacheLife(FAILED);
  return null;
}

/**
 * Prices that approved partners list for one model, keyed by partner id
 * (partner_model_offers()). Null on error.
 */
export async function getModelOffers(
  partnerIds: string[],
  modelId: string,
): Promise<Map<string, ModelPrice[]> | null> {
  "use cache";
  cacheLife("minutes");
  if (!partnerIds.length) return new Map();
  try {
    const { data, error } = await createPublicClient().rpc("partner_model_offers", {
      p_partner_ids: partnerIds.slice(0, 100),
      p_model_id: modelId,
    });
    if (!error && Array.isArray(data)) {
      const out = new Map<string, ModelPrice[]>();
      for (const r of data as Record<string, unknown>[]) {
        const id = r.partner_id as string;
        out.set(id, [
          ...(out.get(id) ?? []),
          { category: r.category_slug as string, variant: (r.variant as string) ?? "", priceOre: r.price_ore as number },
        ]);
      }
      return out;
    }
  } catch {
    // fall through
  }
  cacheLife(FAILED);
  return null;
}

export type PriceListRow = {
  brand: string;
  brandName: string;
  deviceType: string;
  series: string | null;
  model: string;
  modelName: string;
  category: string;
  variant: string;
  priceOre: number;
};

/** The public price list of one approved partner (partner_price_list()). Null on error. */
export async function getPriceList(partnerId: string, locale: Locale): Promise<PriceListRow[] | null> {
  "use cache";
  cacheLife("minutes");
  try {
    // The API returns at most 1,000 rows per request, so read the list in pages (the order is fixed).
    const PAGE = 1000;
    const data: Record<string, unknown>[] = [];
    let error: unknown = null;
    for (let from = 0; from < 20000; from += PAGE) {
      const res = await createPublicClient()
        .rpc("partner_price_list", { p_partner_id: partnerId })
        .range(from, from + PAGE - 1);
      if (res.error || !Array.isArray(res.data)) {
        error = res.error ?? "no data";
        break;
      }
      data.push(...(res.data as Record<string, unknown>[]));
      if (res.data.length < PAGE) break;
    }
    if (!error) {
      return data.map((r) => ({
        brand: r.brand_slug as string,
        brandName: (locale === "da" ? r.brand_name_da : r.brand_name_en) as string,
        deviceType: r.device_type as string,
        series: (r.series as string | null) ?? null,
        model: r.model_slug as string,
        modelName: r.model_name as string,
        category: r.category_slug as string,
        variant: (r.variant as string) ?? "",
        priceOre: r.price_ore as number,
      }));
    }
  } catch {
    // fall through
  }
  cacheLife(FAILED);
  return null;
}

/** Public web address of a picture in the "category-images" bucket. */
export function categoryImageUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/category-images/${path}`;
}

/** Public web address of a picture in the "model-images" bucket. */
export function modelImageUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/model-images/${path}`;
}

/**
 * Pictures of device models, keyed "brand/model" (model slugs are unique per
 * brand). Empty when none are set or they cannot be read: pictures are extra.
 */
export async function getModelImages(): Promise<Map<string, string>> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
  const out = new Map<string, string>();
  try {
    const { data, error } = await createPublicClient()
      .from("device_models")
      .select("slug, image_path, brand:brands(slug)")
      .eq("active", true)
      .not("image_path", "is", null)
      .order("id")
      .range(0, 999);
    if (error || !data) return out;
    for (const m of data) {
      const b = (Array.isArray(m.brand) ? m.brand[0] : m.brand) as { slug: string } | null;
      if (b && m.image_path) out.set(`${b.slug}/${m.slug}`, modelImageUrl(m.image_path as string));
    }
  } catch {
    // pictures are optional
  }
  return out;
}

export type LatestReview = { rating: number; comment: string; createdAt: string; shopName: string; shopId: string };

/** Latest real reviews (with a comment) of approved shops, for the homepage. Null on error. */
export async function getLatestReviews(): Promise<LatestReview[] | null> {
  "use cache";
  cacheLife("minutes");
  try {
    const { data, error } = await createPublicClient().rpc("partner_reviews_latest", { p_limit: 6 });
    if (error || !data) return null;
    return (data as { rating: number; comment: string; created_at: string; shop_name: string; shop_id: string }[])
      .map((r) => ({ rating: r.rating, comment: r.comment, createdAt: r.created_at, shopName: r.shop_name, shopId: r.shop_id }));
  } catch {
    return null;
  }
}

/** Active device types (smartphones, tablets, laptops, ...). Null when unavailable. */
export async function getDeviceTypes(locale: Locale): Promise<CatalogueItem[] | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
  return readCatalogue("device_types", locale);
}

/** The platform-wide commission in percent from the admin's rules; null when there is none. */
export async function getCommissionPercent(): Promise<number | null> {
  "use cache";
  cacheLife("minutes");
  try {
    const { data, error } = await createPublicClient().rpc("public_commission_percent");
    if (!error && data !== null) return Number(data);
  } catch {
    // fall through
  }
  return null;
}

export type PhotoCredit = { brand: string; model: string; author: string; license: string | null; sourceUrl: string | null };

/** Model pictures that carry a credit (author, licence, source), for the Photo credits page; null when the read fails. */
export async function getPhotoCredits(locale: Locale): Promise<PhotoCredit[] | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
  const rows: PhotoCredit[] = [];
  try {
    const supabase = createPublicClient();
    // The API returns at most 1,000 rows per request.
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("device_models")
        .select("id, name, image_credit, image_license, image_source_url, brand:brands(name_da, name_en)")
        .eq("active", true)
        .not("image_path", "is", null)
        .not("image_credit", "is", null)
        .order("id")
        .range(from, from + 999);
      if (error) throw error;
      for (const m of data) {
        const b = (Array.isArray(m.brand) ? m.brand[0] : m.brand) as { name_da: string; name_en: string } | null;
        rows.push({
          brand: (locale === "da" ? b?.name_da : b?.name_en) ?? "",
          model: m.name as string,
          author: m.image_credit as string,
          license: (m.image_license as string | null) ?? null,
          sourceUrl: (m.image_source_url as string | null) ?? null,
        });
      }
      if (data.length < 1000) break;
    }
  } catch {
    cacheLife(FAILED); // do not keep a failure cached for hours
    return null;
  }
  return rows.sort((a, b) => a.brand.localeCompare(b.brand) || a.model.localeCompare(b.model, undefined, { numeric: true }));
}
