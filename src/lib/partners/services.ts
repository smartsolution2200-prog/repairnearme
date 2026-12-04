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

/**
 * Words that point a pasted price line at a repair category, in Danish and
 * English. Matching is by catalogue slug, the category's shown name, or one of
 * these words. They describe repairs only; no prices live here.
 */
export const CATEGORY_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  "screen-replacement": ["skærm", "skaerm", "screen", "display", "lcd", "oled", "touch", "glas foran"],
  "battery-replacement": ["batteri", "battery"],
  "charging-port": ["ladestik", "ladeport", "charging", "charge port", "opladning", "usb-c", "lightning"],
  camera: ["kamera", "camera", "linse", "lens"],
  speaker: ["højttaler", "hoejttaler", "speaker", "ørehøjttaler", "earpiece"],
  microphone: ["mikrofon", "microphone", "mic"],
  "back-glass": ["bagglas", "bagside", "back glass", "backglass", "back cover", "bagcover"],
  "water-damage-inspection": ["vandskade", "water damage", "væskeskade"],
  "software-troubleshooting": ["software", "styresystem", "fejlfinding", "diagnose", "diagnosis", "diagnostics"],
  "data-recovery-enquiry": ["datagendannelse", "data recovery", "gendannelse"],
  "other-hardware-repair": ["knap", "knapper", "button", "buttons", "flash", "lommelygte", "sensor", "vibrator"],
};

export type PasteResult = {
  /** Lowest price found per category, in øre ("from" price). */
  prices: Record<string, number>;
  /** Number of lines that gave a price. */
  used: number;
  /** Lines with text that could not be matched to a repair or a price. */
  skipped: string[];
};

/** The last price-like token on a line: "899", "1.299", "499,50", "899 kr", "899,-". */
const PRICE_TOKEN = /(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:kr\.?|dkk|-)?\s*$/i;

/**
 * Reads a pasted price list (one repair per line, e.g. copied from a shop's
 * own website or a spreadsheet: "iPhone 13 Skærm 899 kr", "battery;499") and
 * returns the lowest price per repair category. Lines may be separated by
 * tabs, commas or semicolons. Longer keywords win, so "back glass" is not read
 * as "glass" for the screen.
 */
export function parsePastedPrices(
  text: string,
  categories: readonly { slug: string; name: string }[],
  keywords: Readonly<Record<string, readonly string[]>> = CATEGORY_KEYWORDS,
): PasteResult {
  const words: { slug: string; word: string }[] = [];
  for (const c of categories) {
    words.push({ slug: c.slug, word: c.slug.toLowerCase() }, { slug: c.slug, word: c.name.toLowerCase() });
    for (const w of keywords[c.slug] ?? []) words.push({ slug: c.slug, word: w.toLowerCase() });
  }
  words.sort((a, b) => b.word.length - a.word.length);

  const prices: Record<string, number> = {};
  const skipped: string[] = [];
  let used = 0;
  for (const raw of text.slice(0, 100_000).split(/\r?\n/).slice(0, 2000)) {
    // Separators become spaces; a comma between digits stays (499,50).
    const line = raw.replace(/[\t;|]+|,(?!\d)|(?<!\d),/g, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const m = PRICE_TOKEN.exec(line);
    const lower = line.toLowerCase();
    const hit = words.find((w) => lower.includes(w.word));
    const price = m ? parsePriceKr(m[1]) : null;
    if (!hit || !price?.ok || price.ore === null) {
      skipped.push(raw.trim().slice(0, 80));
      continue;
    }
    used++;
    const prev = prices[hit.slug];
    if (prev === undefined || price.ore < prev) prices[hit.slug] = price.ore;
  }
  return { prices, used, skipped };
}
