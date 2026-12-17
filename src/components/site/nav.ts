// Spec section 10 main navigation (Login is rendered by AuthNav).
// "How it works" stays in the footer only, so the header fits at 1280px.
export const NAV_ITEMS = [
  { href: "/find-repair", key: "findRepair" },
  { href: "/tasks", key: "tasks" },
  { href: "/how-it-works", key: "howItWorks", footerOnly: true },
  { href: "/business", key: "business" },
  { href: "/become-partner", key: "becomePartner" },
  { href: "/track", key: "track" },
] as const;

/** One device group of the catalogue for the "Categories" menu. */
export type NavCategory = { key: string; label: string; image: string | null };
/** One repair category of the catalogue (screen, battery, ...). */
export type NavRepair = { slug: string; name: string };
