// Spec section 10 main navigation (Login is rendered by AuthNav).
export const NAV_ITEMS = [
  { href: "/", key: "home" },
  { href: "/find-repair", key: "findRepair" },
  { href: "/how-it-works", key: "howItWorks" },
  { href: "/business", key: "business" },
  { href: "/become-partner", key: "becomePartner" },
  { href: "/track", key: "track" },
  { href: "/cart", key: "cart" },
] as const;
