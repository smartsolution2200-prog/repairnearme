/**
 * Site-wide settings that are not translations. Change them here, not in
 * components.
 */
export const SITE = {
  /** Public contact address shown in the footer and on info pages. */
  contactEmail: "info@repairnearme.dk",
  /** Company behind the site (About page, Terms, Privacy). Admin > Settings phone wins. */
  company: {
    name: "ITSMARTSOLUTIONS",
    cvr: "39832860",
    street: "Thorsgade 2 kl.",
    postcode: "2200",
    city: "København N",
    phone: "52 52 95 93",
    /** Phone support, Monday to Friday (not the shop's opening hours). */
    phoneHours: { from: "12:00", to: "17:00" },
  },
  /**
   * What public pages show. Features that are not built yet ("coming later")
   * stay in the code but are hidden while showComingLater is false. Shop
   * counts are only shown once there are at least minShopsForCount shops.
   */
  publicDisplay: {
    showComingLater: false,
    minShopsForCount: 5,
  },
  /** Launch city centre (Copenhagen City Hall), used for "featured near you". */
  launchCity: { lat: 55.6761, lng: 12.5683 },
  /** Radius and count for the homepage "featured local repair providers". */
  featuredRadiusKm: 15,
  featuredLimit: 6,
  /** Radius choices on the search page (km); the first is the default. */
  searchRadiiKm: [25, 2, 5, 10, 50, 100] as const,
  /** Maximum partners returned by one search. */
  searchLimit: 50,
  /** Service radius choices (km) a partner can pick for pickup and home visits. */
  partnerServiceRadiiKm: [3, 5, 10, 15, 25, 50, 100, 400] as const,
  /** Address lookup provider (server-side only). Searches stay in Denmark. */
  geocoder: {
    url: "https://nominatim.openstreetmap.org/search",
    userAgent: "RepairNearMe/1.0 (+https://repairnearme.dk)",
    countryCode: "dk",
  },
} as const;

/** Public base URL for metadata, the sitemap and robots.txt. */
export function siteBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  return configured && /^https?:\/\//.test(configured) ? configured.replace(/\/+$/, "") : "https://repairnearme.dk";
}

/** True when a shop count is large enough to show on public pages. */
export function showShopCount(count: number | null | undefined): count is number {
  return typeof count === "number" && count >= SITE.publicDisplay.minShopsForCount;
}
