/**
 * Partner repair services, prices and brands: parsing and validation of the
 * services form, and helpers for the public search. Pure functions (no Next
 * or Supabase imports) so the rules can be unit tested.
 */

/** Highest starting price a partner can enter, in kroner (matches the database check). */
export const MAX_PRICE_KR = 100000;

export type PriceResult = { ok: true; ore: number | null } | { ok: false };

/**
 * Reads a price typed in kroner: "499", "499,50", "499.5", "1.299", "1 299 kr".
 * Empty means "price on quote" (null). Returns øre (1 kr = 100 øre).
 */
export function parsePriceKr(input: unknown): PriceResult {
  let s = typeof input === "string" ? input.trim().toLowerCase() : "";
  s = s.replace(/\s|kr\.?|dkk/g, "");
  if (!s) return { ok: true, ore: null };
  // Danish thousands separators: 1.299 or 1.299,50
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return { ok: false };
  const ore = Math.round(Number(s) * 100);
  if (!Number.isFinite(ore) || ore > MAX_PRICE_KR * 100) return { ok: false };
  return { ok: true, ore };
}

/** Øre as a plain number for an input field: 49900 -> "499", 49950 -> "499,50" (da). */
export function oreToInput(ore: number | null, locale: string): string {
  if (ore === null) return "";
  const kr = ore / 100;
  const text = Number.isInteger(kr) ? String(kr) : kr.toFixed(2);
  return locale === "da" ? text.replace(".", ",") : text;
}

/** A price in øre as Danish kroner for customers; øre are shown only when not whole kroner. */
export function formatKr(ore: number, locale: string): string {
  const whole = ore % 100 === 0;
  return new Intl.NumberFormat(locale === "da" ? "da-DK" : "en-DK", {
    style: "currency",
    currency: "DKK",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(ore / 100);
}

export type ServiceRow = { slug: string; offered: boolean; priceOre: number | null };
export type ServicesErrors = Partial<Record<string, "priceInvalid">>;

/** Reads offer-<slug> checkboxes and price-<slug> fields for each category. */
export function readServices(
  get: (name: string) => unknown,
  categorySlugs: readonly string[],
): { rows: ServiceRow[]; errors: ServicesErrors; raw: Record<string, string> } {
  const rows: ServiceRow[] = [];
  const errors: ServicesErrors = {};
  const raw: Record<string, string> = {};
  for (const slug of categorySlugs) {
    const offered = get(`offer-${slug}`) === "on";
    const text = typeof get(`price-${slug}`) === "string" ? String(get(`price-${slug}`)).slice(0, 20) : "";
    raw[slug] = text;
    const price = parsePriceKr(text);
    if (!price.ok) {
      if (offered) errors[slug] = "priceInvalid";
      rows.push({ slug, offered, priceOre: null });
    } else {
      rows.push({ slug, offered, priceOre: offered ? price.ore : null });
    }
  }
  return { rows, errors, raw };
}

/** Brand checkboxes brand-<slug>, limited to known brands. */
export function readBrands(get: (name: string) => unknown, brandSlugs: readonly string[]): string[] {
  return brandSlugs.filter((slug) => get(`brand-${slug}`) === "on");
}

export type Offer = { categories: string[]; brands: string[]; prices: Record<string, number> };

/** Whether a partner's offer matches the chosen category and brand (null = any). */
export function matchesOffer(offer: Offer | undefined, category: string | null, brand: string | null): boolean {
  if (!category && !brand) return true;
  if (!offer) return false;
  return (!category || offer.categories.includes(category)) && (!brand || offer.brands.includes(brand));
}

/** Starting price to show: for the chosen category, else the lowest listed. Null if none. */
export function startingPrice(offer: Offer | undefined, category: string | null): number | null {
  if (!offer) return null;
  if (category) return offer.prices[category] ?? null;
  const all = Object.values(offer.prices);
  return all.length ? Math.min(...all) : null;
}
