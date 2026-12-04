/**
 * Site-wide settings that are not translations. Change them here, not in
 * components.
 */
export const SITE = {
  /** Public contact address shown in the footer and on info pages. */
  contactEmail: "info@repairnearme.dk",
  /** Launch city centre (Copenhagen City Hall), used for "featured near you". */
  launchCity: { lat: 55.6761, lng: 12.5683 },
  /** Radius and count for the homepage "featured local repair providers". */
  featuredRadiusKm: 15,
  featuredLimit: 6,
} as const;
